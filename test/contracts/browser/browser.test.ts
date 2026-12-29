import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test, { after } from 'node:test';
import { makePace } from '../../../sim/pace.ts';
import { simulatedBrowser } from '../../../sim/ports/browser/browser.ts';
import { simulatedQueue } from '../../../sim/ports/browser/queue.ts';
import { makeComputer } from '../../../sim/ports/computer.ts';
import { serve } from '../../../sim/server/server.ts';
import { binaryOf } from '../../../sim/ports/browser/site.ts';
import { village } from '../../../sim/worlds/village.ts';
import { chromiumBrowser } from '../../../src/browser/adapters/browser/chromium.ts';
import type { Answer, Answered, Browser, Came, Heard, Session, Tab } from '../../../src/browser/ports/browser.ts';
import { systemClock } from '../../../src/shared/adapters/clock/system.ts';
import { borrowedBrowsers, carriedNames, got, lives, marked, looked, neverReady, scratch } from '../../driver/real.ts';

type Side = { browser: Browser; origin: string; elsewhere: string;
  /** The page at `path` has been left: it never said that it had loaded, and what it still waited for was given up. */
  left(path: string): Promise<void>;
  /** What reached the site and the other one, each with whether it carried the page's header. */
  heard(): string[];
  hits?: { headers: Record<string, string> }[]; reachedElsewhere?: { method: string; path: string; headers: Record<string, string> }[] };

/** One browser for all the tests of a side, and a tab of its own for each. */
function contract(side: string, make: () => Promise<Side>) {
  let made: Side;
  let session: Session;
  // On first use, not in a hook: the runner puts several files into one process, and there a hook runs also for tests it skips.
  let started: Promise<void> | null = null;
  const ready = () => (started ??= (async () => {
    made = await make();
    assert.equal(await made.browser.running('p'), null);
    assert.equal(await made.browser.start('p', false, () => {}), true);
    session = await made.browser.running('p') as Session;
  })());
  after(async () => {
    if (!started) return;
    await session.leave();
    assert.equal(await made.browser.end('p'), true);
    assert.equal(await made.browser.end('p'), false);
  });

  const on = (name: string, body: (tab: Tab, at: (path: string) => string) => Promise<void>) => test(`${side} browser: ${name}`, async () => {
    await ready();
    const tab = await session.tab();
    try { await body(tab, (path) => `${made.origin}${path}`); } finally { await tab.close(); }
    assert.equal(session.tabCount(), 0);
  });
  const open = async (tab: Tab, address: string) => {
    const answers: Answered[] = [];
    const stop = tab.listen({ answered: (answer) => answers.push(answer) });
    assert.deepEqual(await tab.open(address), { came: true });
    await tab.settled();
    stop();
    return answers;
  };

  on('a page is read with the frames a person sees, and its title and address', async (tab, at) => {
    await open(tab, at('/'));
    const { text } = await tab.text();
    assert.match(text, /Welcome[\s\S]*password: borrow-a-saw \?ticket=abc[\s\S]*stranger[\s\S]*Open on Tuesdays/);
    assert.doesNotMatch(text, /under the pot/);
    assert.deepEqual([tab.address(), await tab.title()], [at('/'), 'Hollowmere Tool Library']);
    assert.ok((await tab.picture()).length > 10);
    assert.match(await tab.html(), /Welcome/);
  });

  on('a redirect is heard with the address that was asked, and a refusal with its status', async (tab, at) => {
    const answers = await open(tab, at('/loans'));
    const landed = answers.filter((one) => one.navigation).at(-1)!;
    assert.deepEqual([landed.first, new URL(landed.address).pathname, landed.status], [at('/loans'), '/sign-in', 200]);
    assert.equal(await tab.asksPassword(), true);
    assert.equal((await open(tab, at('/refused'))).find((one) => one.navigation)?.status, 403);
  });

  on('the requests of the page, of its worker and of its scrolling are heard, with names of headers', async (tab, at) => {
    const answers = await open(tab, at('/tools'));
    const first = answers.find((one) => one.address === at('/api/tools?page=1'))!;
    assert.equal((await first.headers())['x-tool-key'], 'made-by-the-page');
    assert.ok(first.headerNames().includes('x-tool-key'));
    assert.equal(first.status, 200);
    assert.ok(answers.some((one) => one.address === at('/api/hours')));
    const scrolled: string[] = [];
    tab.listen({ asked: (request) => scrolled.push(request.address) });
    while (await tab.scroll()) await tab.settled();
    assert.ok(scrolled.includes(at('/api/tools?page=2')));
  });

  on('a question by the browser itself carries the cookies only when told, bytes go as they are, and a redirect is followed', async (tab, at) => {
    const bytes = new TextEncoder().encode('raw bytes');
    const searched = (answer: Came<Answer>) => (answer.came ? JSON.parse(answer.text).asked : answer.why);
    const direct = (path: string, credentials: 'include' | 'same-origin', body?: Uint8Array) =>
      tab.direct({ address: at(path), method: body ? 'POST' : 'GET', headers: {}, ...(body ? { body } : {}), credentials });
    assert.equal(searched(await direct('/api/search', 'same-origin', bytes)), 'raw bytes');
    await open(tab, at('/'));
    assert.equal(searched(await tab.ask({ address: at('/api/search'), method: 'POST', headers: {}, body: bytes, credentials: 'same-origin' })), 'raw bytes');
    const { email, password } = village.site.account;
    await tab.direct({ address: at('/sign-in'), method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `${new URLSearchParams({ email, password })}`, credentials: 'include' });
    const status = async (answer: Promise<Came<Answer>>) => { const got = await answer; return got.came ? [got.status, new URL(got.address).pathname] : got.why; };
    assert.deepEqual(await status(direct('/files/members.csv', 'include')), [200, '/files/members.csv']);
    assert.deepEqual(await status(direct('/files/members.csv', 'same-origin')), [200, '/sign-in']);
  });

  on('what a click would send is held back once armed, and goes out before', async (tab, at) => {
    const sent: (string | null)[] = [];
    await open(tab, at('/search'));
    tab.listen({ asked: (request) => { if (request.method === 'POST') sent.push(request.body()); } });
    const hold = await tab.holdBack((method) => method === 'GET');
    assert.equal(await tab.click('Search'), true);
    await tab.settled();
    assert.equal(hold.held().length, 0);
    hold.arm();
    await tab.click('Search');
    await tab.settled();
    assert.deepEqual(hold.held().map((one) => [one.method, one.address]), [['POST', at('/api/search')]]);
    assert.match(sent[0] ?? '', /"q":"ladder"/);
    await hold.stop();
    assert.equal(await tab.click('no such words'), false);
  });

  on('a click on a link goes there', async (tab, at) => {
    await open(tab, at('/'));
    assert.equal(await tab.click('Files'), true);
    await tab.settled();
    assert.equal(tab.address(), at('/files'));
    const links = await tab.links();
    assert.deepEqual(links.find((one) => one.text === 'Rules'), { text: 'Rules', address: at('/rules'), download: true });
    const file = await tab.file(at('/files/catalogue.csv'));
    assert.ok(file.came);
    assert.deepEqual([file.status, new TextDecoder().decode(file.body)], [200, 'tool,count\nladder,2\n']);
    const gone = await tab.file(at('/files/gone.pdf'));
    assert.ok(gone.came && gone.status === 404);
  });

  on('a page asks from inside, with headers, by POST too, and not past the site when told so', async (tab, at) => {
    await open(tab, at('/'));
    const got = await tab.ask({ address: at('/api/tools?page=1'), method: 'GET', headers: { 'x-tool-key': 'made-by-the-page' }, credentials: 'same-origin' });
    assert.ok(got.came && got.status === 200 && JSON.parse(got.text).tools[0] === 'ladder');
    const posted = await tab.ask({ address: at('/api/search'), method: 'POST', headers: {}, body: '{"q":1}', credentials: 'same-origin' });
    assert.ok(posted.came && JSON.parse(posted.text).asked === '{"q":1}');
    const away = await tab.ask({ address: `${made.elsewhere}/take`, method: 'GET', headers: {}, credentials: 'same-origin', mode: 'same-origin' });
    assert.equal(away.came, false);
  });

  on('an answer that says to wait says for how long, to the page and to whoever listens, and for a file', async (tab, at) => {
    await open(tab, at('/'));
    const heard: (string | null)[] = [];
    tab.listen({ answered: (answer) => heard.push(answer.retryAfter) });
    const asked = await tab.ask({ address: at('/api/in-an-hour'), method: 'GET', headers: {}, credentials: 'same-origin' });
    assert.ok(asked.came && asked.status === 429 && asked.headers['retry-after'] === '3600');
    await tab.settled();
    assert.deepEqual(heard, ['3600']);
    const file = await tab.file(at('/api/in-an-hour'));
    assert.ok(file.came && file.retryAfter === '3600');
  });

  on('a script gets a page that goes where it is told, and is heard', async (tab, at) => {
    const heard: string[] = [];
    tab.listen({ asked: (request) => heard.push(request.address) });
    const page = tab.scriptPage() as { goto(address: string): Promise<unknown>; url(): string; title(): Promise<string> };
    await page.goto(at('/hours'));
    assert.deepEqual([page.url(), await page.title()], [at('/hours'), 'Hours']);
    assert.ok(heard.includes(at('/hours')));
  });

  on('a guarded tab goes nowhere it may not, not by a redirect either, and hears what was kept back', async (tab, at) => {
    const kept: [string, boolean][] = [];
    await tab.guard(async (address) => new URL(address).hostname !== 'localhost', (address, page) => kept.push([address, page]));
    await open(tab, at('/'));
    assert.match((await tab.text()).text, /Welcome/);
    const asked = await tab.ask({ address: at('/to-here'), method: 'GET', headers: {}, credentials: 'same-origin' });
    assert.equal(asked.came, false);
    assert.equal((await tab.file(at('/to-here/copy.txt'))).came, false);
    assert.equal((await tab.open(at('/to-here'))).came, false);
    assert.deepEqual(kept, [['http://localhost/notes', false], ['http://localhost/notes', true]]);
  });
  test(`${side} browser: a name is looked up as this computer does, beside its own addresses`, async () => {
    await ready();
    const { at, own } = await made.browser.resolve('localhost');
    assert.ok(at.includes('127.0.0.1') || at.includes('::1'), `localhost leads to ${at}`);
    assert.ok(own.includes('127.0.0.1'));
    assert.deepEqual((await made.browser.resolve('nothing.invalid')).at, []);
  });
  on('bytes come as they are, some megabytes of them, from the page and without one', async (tab, at) => {
    await open(tab, at('/'));
    for (const by of ['ask', 'direct'] as const) {
      const got = await tab[by]({ address: at('/api/photo'), method: 'GET', headers: {}, credentials: 'same-origin', as: 'bytes' });
      assert.ok(got.came && got.status === 200);
      assert.ok(Buffer.from(got.bytes!).equals(binaryOf(3_000_000)), by);
      assert.equal(got.text, '');
    }
  });

  for (const [what, path, like] of [['of the page', '/inbox', '/never/inbox'], ['of a worker', '/desk', '/api/tools']] as const) {
    on(`a page is left at once at a request ${what}, before it has loaded and before an answer to that request`, async (tab, at) => {
      const heard = Promise.withResolvers<Heard>();
      tab.listen({ asked: (request) => { if (!request.navigation && request.address.includes(like)) heard.resolve(request); } });
      // Not waited for: the request comes while the page is still opening.
      const opening = tab.open(at(path)).catch(() => { /* the page was left under it */ });
      const headers = await tab.leaveWith(await heard.promise);
      assert.deepEqual([headers['x-tool-key'], tab.address()], ['made-by-the-page', 'about:blank']);
      await opening;
      await made.left(path);
    });
  }

  on('headers go along a redirect only where they may, looked at before each step', async (tab, at) => {
    await open(tab, at('/'));
    const headers = { 'x-tool-key': 'made-by-the-page' };
    const reached = async (mayCarry?: (address: string) => boolean) => {
      const before = made.heard().length;
      const got = await tab.direct({ address: at('/api/hop'), method: 'GET', headers, credentials: 'same-origin', ...(mayCarry ? { mayCarry } : {}) });
      assert.ok(got.came && got.status === 200, JSON.stringify(got));
      return made.heard().slice(before);
    };
    assert.deepEqual(await reached(), ['/api/hop with it', 'elsewhere /taken without it']);
    assert.deepEqual(await reached(() => true), ['/api/hop with it', 'elsewhere /taken with it']);
  });

  on('a question from the page with copied headers, and a redirect of it, give them only to where they may go', async (tab, at) => {
    await open(tab, at('/'));
    const headers = { 'x-tool-key': 'made-by-the-page' };
    const reached = async (path: string, mayCarry: (address: string) => boolean, guarded = false) => {
      made.heard();
      const before = made.heard().length;
      if (guarded) await tab.guard(async () => true, () => {});
      const got = await tab.ask({ address: at(path), method: 'GET', headers, credentials: 'same-origin', mayCarry });
      assert.ok(got.came && got.status === 200, JSON.stringify(got));
      return made.heard().slice(before);
    };
    const only = (address: string) => new URL(address).origin === new URL(at('/')).origin;
    assert.deepEqual(await reached('/api/hop', only), ['/api/hop with it', 'elsewhere /taken without it']);
    assert.deepEqual(await reached('/api/hop', () => true), ['/api/hop with it', 'elsewhere /taken with it']);
    // Also where a fence stops each request before this does.
    assert.deepEqual(await reached('/api/hop', only, true), ['/api/hop with it', 'elsewhere /taken without it']);
  });

  on('a question with copied headers is known however it is spelled, and at every step', async (tab, at) => {
    await open(tab, at('/'));
    const only = (address: string) => new URL(address).origin === new URL(at('/')).origin;
    const headers = { 'x-tool-key': 'made-by-the-page', Accept: 'text/plain', accept: 'application/json', referer: 'http://nowhere.example/', 'x-name': 'Ren\u00e9' };
    for (const path of ['/api/hop?a=1|2 3', '/api/hop#part']) {
      const before = made.heard().length;
      const got = await tab.ask({ address: at(path), method: 'get', headers, credentials: 'same-origin', mayCarry: only });
      assert.ok(got.came && got.status === 200, JSON.stringify(got));
      assert.deepEqual(made.heard().slice(before).map((one) => one.replace(/\?\S*/, '')), ['/api/hop with it', 'elsewhere /taken without it'], path);
    }
  });

  on('a redirect kept by the browser, one that leads back, and two questions at once give the headers only where they may go', async (tab, at) => {
    await open(tab, at('/'));
    const only = (address: string) => new URL(address).origin === new URL(at('/')).origin;
    const ask = (path: string, mayCarry = only) => tab.ask({ address: at(path), method: 'GET', headers: { 'x-tool-key': 'made-by-the-page' }, credentials: 'same-origin', mayCarry });
    const reached = async (work: () => Promise<Came<Answer>[]>) => {
      const before = made.heard().length;
      for (const got of await work()) assert.ok(got.came && got.status === 200, JSON.stringify(got));
      return made.heard().slice(before);
    };
    // The second time the browser may follow the redirect out of its cache.
    for (const _ of [1, 2]) assert.deepEqual((await reached(async () => [await ask('/api/moved-for-good')])).filter((one) => one.startsWith('elsewhere')), ['elsewhere /taken without it']);
    const back = await reached(async () => [await ask('/api/away-and-back')]);
    // Back on the first site they may go along again.
    assert.deepEqual(back.sort(), ['/api/away-and-back with it', '/api/hours with it', 'elsewhere /back without it']);
    // The made-up site turns every redirect into a GET; only a real one keeps the body for the next step.
    if (side === 'real') {
      const away = made.reachedElsewhere!.length;
      const posted = await tab.ask({ address: at('/api/post-away'), method: 'POST', headers: { 'x-tool-key': 'made-by-the-page' }, body: 'x', credentials: 'same-origin', mayCarry: only });
      assert.ok(!posted.came && /was stopped/.test(posted.why), JSON.stringify(posted));
      assert.deepEqual(made.reachedElsewhere!.slice(away).filter((one) => one.method !== 'OPTIONS'), []);
    }
    const both = await reached(() => Promise.all([ask('/api/hop'), ask('/api/hop', () => true)]));
    assert.deepEqual(both.filter((one) => one.startsWith('elsewhere')).sort(), ['elsewhere /taken with it', 'elsewhere /taken without it']);
  });

  if (side === 'real') test('real browser: what the page asks by itself meanwhile, the same address too, keeps its own headers', async () => {
    await ready();
    const tab = await session.tab();
    await tab.open(`${made.origin}/`);
    const page = tab.scriptPage() as { evaluate(code: string): Promise<unknown> };
    await page.evaluate(`globalThis.asking = true; (function again() { if (asking) fetch('/api/hop', { headers: { 'x-tool-key': 'its-own' } }).then(again, again); })()`);
    const from = made.hits!.length;
    const away = made.reachedElsewhere!.length;
    const got = await tab.ask({ address: `${made.origin}/api/hop`, method: 'GET', headers: { 'x-tool-key': 'made-by-the-page' }, credentials: 'same-origin', mayCarry: (address) => address.startsWith(made.origin) });
    await page.evaluate('asking = false');
    await tab.close();
    assert.ok(got.came, JSON.stringify(got));
    const carried = (hits: { headers: Record<string, string> }[]) => hits.map((hit) => hit.headers['x-tool-key']);
    assert.ok(!carried(made.reachedElsewhere!.slice(away)).includes('made-by-the-page'));
    assert.ok(carried(made.hits!.slice(from)).includes('its-own'));
    assert.ok(carried(made.reachedElsewhere!.slice(away)).includes('its-own'), 'what is the page\'s own goes as the page sends it');
  });

  on('a site that lets no page ask it gets no answer to the page, and one to the browser itself', async (tab, at) => {
    await open(tab, at('/'));
    const address = `${made.elsewhere}/closed`;
    const ask = { address, method: 'GET', headers: { 'x-tool-key': 'made-by-the-page' }, credentials: 'same-origin', mayCarry: () => true } as const;
    const refused = await tab.ask(ask);
    assert.ok(!refused.came && refused.unallowed, JSON.stringify(refused));
    const nowhere = await tab.ask({ ...ask, address: 'http://nothing.invalid/x' });
    assert.ok(!nowhere.came && !nowhere.unallowed, JSON.stringify(nowhere));
    const got = await tab.direct(ask);
    assert.ok(got.came && got.status === 200);
  });

  if (side === 'real') test('real browser: a question from the page is a page\'s own, and one without a page says what it is told to', async () => {
    await ready();
    const tab = await session.tab();
    await tab.open(`${made.origin}/`);
    const from = made.hits!.length;
    const headers = { 'x-tool-key': 'made-by-the-page' };
    await tab.ask({ address: `${made.origin}/api/tools`, method: 'GET', headers, credentials: 'same-origin', mayCarry: () => true });
    const said = { referer: `${made.origin}/tools`, origin: made.origin, 'accept-language': 'pl' };
    await tab.direct({ address: `${made.origin}/api/tools`, method: 'GET', headers: { ...headers, ...said }, credentials: 'same-origin' });
    const [page, none] = made.hits!.slice(from).map((hit) => hit.headers);
    assert.deepEqual([page!.referer, page!['sec-fetch-mode'], page!['sec-fetch-site'], page!['x-tool-key']], [`${made.origin}/`, 'cors', 'same-origin', 'made-by-the-page']);
    assert.deepEqual([none!.referer, none!.origin, none!['accept-language'], none!['sec-fetch-mode']], [said.referer, said.origin, 'pl', undefined]);
    await tab.close();
  });

  if (side === 'real') test('real browser: a redirect that a service worker follows is stripped as well', async () => {
    await ready();
    const tab = await session.tab();
    await tab.open(`${made.origin}/`);
    const page = tab.scriptPage() as { evaluate(code: string): Promise<unknown> };
    await page.evaluate(`(async () => {
      const claimed = new Promise((done) => { navigator.serviceWorker.oncontrollerchange = done; });
      await navigator.serviceWorker.register('/passing-worker.js');
      await claimed;
    })()`);
    made.heard();
    const before = made.heard().length;
    const got = await tab.ask({ address: `${made.origin}/api/hop`, method: 'GET', headers: { 'x-tool-key': 'made-by-the-page' }, credentials: 'same-origin', mayCarry: (address) => address.startsWith(made.origin) });
    await page.evaluate('navigator.serviceWorker.getRegistrations().then((all) => Promise.all(all.map((one) => one.unregister())))');
    await tab.close();
    assert.ok(got.came, JSON.stringify(got));
    assert.deepEqual(made.heard().slice(before), ['/api/hop with it', 'elsewhere /taken without it']);
  });

  test(`${side} browser: with only, a tab itself goes nowhere else: by a redirect, a click, a script of the page, a question or a file`, async () => {
    await ready();
    const at = (path: string) => `${made.origin}${path}`;
    const own = new URL(made.origin).origin;
    const elsewhere = () => made.heard().filter((one) => one.startsWith('elsewhere ') && /\/taken /.test(one)).length;
    const before = elsewhere();
    /** A tab of its own for each way off: a page that was held is still on its way to the browser's page of errors. */
    async function held(go: (tab: Tab, kept: Promise<string>) => Promise<void>) {
      const tab = await session.tab();
      const kept = Promise.withResolvers<string>();
      await tab.guard(async () => true, () => {}, {
        opens: (address) => /^(about|chrome-error):/.test(address) || new URL(address).origin === own,
        kept: (address) => kept.resolve(new URL(address).pathname),
      });
      try { await go(tab, kept.promise); } finally { await tab.close(); }
    }
    await held(async (tab, kept) => {
      assert.equal((await tab.open(at('/sends-on'))).came, false);
      assert.equal(await kept, '/taken');
    });
    await held(async (tab, kept) => {
      // What a page loads for itself from there is not held.
      await open(tab, at('/abroad'));
      assert.equal(await tab.click('Partner'), true);
      assert.equal(await kept, '/taken');
    });
    await held(async (tab, kept) => {
      await tab.open(at('/leads-on'));
      assert.equal(await kept, '/taken');
    });
    await held(async (tab) => {
      await open(tab, at('/'));
      const asked: string[] = [];
      const answer = await tab.ask({ address: at('/api/hop'), method: 'GET', headers: {}, credentials: 'same-origin', mayGo: (address) => { asked.push(new URL(address).pathname); return new URL(address).origin === own; } });
      assert.equal(answer.came, false);
      assert.deepEqual(asked, ['/api/hop', '/taken']);
      assert.equal((await tab.file(at('/api/hop'))).came, false);
    });
    assert.equal(elsewhere(), before);
  });

  // Frames of another site are a real browser\'s.
  if (side === 'real') test('real browser: with only, a frame that a click leads away is held, and one that the page brings along is left out of what is read', async () => {
    await ready();
    const tab = await session.tab();
    const { origin } = made;
    const beside = origin.replace('127.0.0.1', 'localhost');
    const kept = Promise.withResolvers<string>();
    await tab.guard(async () => true, () => {}, { opens: (address) => /^(about|chrome-error):/.test(address) || address.startsWith(origin), kept: (address) => kept.resolve(address) });
    const foreign: string[] = [];
    tab.listen({ asked: (request) => { if (request.foreign) foreign.push(request.address.replace(beside, '')); } });
    const page = tab.scriptPage() as { evaluate(code: string): Promise<unknown>; frames(): { url(): string; evaluate(code: string): Promise<unknown> }[] };
    await tab.open(`${origin}/hours`);
    await page.evaluate(`new Promise((done) => {
      const frame = document.createElement('iframe'); frame.name = 'box'; frame.onload = done; frame.src = '${beside}/?theirs';
      const link = document.createElement('a'); link.href = '${beside}/hours?led'; link.target = 'own'; link.textContent = 'Lead away';
      const own = document.createElement('iframe'); own.name = 'own'; own.src = '/tools';
      document.body.append(frame, own, link);
    })`);
    await page.frames().find((one) => one.url().startsWith(beside))!.evaluate(`fetch('/api/hours').then((got) => got.text())`);
    await tab.settled();
    const { text, others } = await tab.text();
    assert.equal(others, true);
    assert.match(text, /Open on Tuesdays[\s\S]*All tools/);
    assert.doesNotMatch(text, /Welcome/);
    // The page's own link there is its own; those of the frame are not.
    assert.deepEqual((await tab.links()).filter((link) => link.address.startsWith(beside)).map((link) => link.address), [`${beside}/hours?led`]);
    assert.ok((await tab.picture()).length > 10);
    assert.ok(foreign.includes('/?theirs') && foreign.includes('/api/hours'), foreign.join(' '));
    const before = made.hits!.length;
    assert.equal(await tab.click('Lead away'), true);
    assert.equal(await kept.promise, `${beside}/hours?led`);
    await tab.settled();
    assert.equal(made.hits!.length, before);
    await tab.close();
  });

  // Frames, windows and sockets are things only a real browser has.
  if (side === 'real') test('real browser: a guard reaches frames of another site, windows the page opens and sockets, and leaves other tabs alone', async () => {
    await ready();
    const [guarded, person] = [await session.tab(), await session.tab()];
    const { origin, elsewhere, reachedElsewhere } = made;
    const before = reachedElsewhere!.length;
    const reached = () => reachedElsewhere!.slice(before).map((hit) => hit.path);
    const kept: string[] = [];
    const windowKept = Promise.withResolvers<void>();
    await guarded.guard(async (address) => new URL(address).port !== new URL(elsewhere).port, (address) => {
      kept.push(new URL(address).pathname);
      if (kept.at(-1) === '/from-window') windowKept.resolve();
    });
    const beside = origin.replace('127.0.0.1', 'localhost');
    type Page = { evaluate(code: string): Promise<unknown>; frames(): { url(): string; evaluate(code: string): Promise<unknown> }[] };
    const page = guarded.scriptPage() as Page;
    await guarded.open(`${origin}/`);
    await page.evaluate(`new Promise((done) => { const frame = document.createElement('iframe'); frame.onload = done; frame.src = '${beside}/hours'; document.body.append(frame); })`);
    const frame = page.frames().find((one) => one.url().startsWith(beside))!;
    await frame.evaluate(`fetch('${elsewhere}/from-frame').catch(() => {})`);
    await page.evaluate(`fetch('${elsewhere}/from-page').catch(() => {})`);
    await page.evaluate(`new Promise((done) => { new WebSocket('${elsewhere.replace('http', 'ws')}/socket').onclose = done; })`);
    await page.evaluate(`const link = document.createElement('a'); link.href = '${elsewhere}/from-window'; link.target = '_blank'; link.textContent = 'Away'; document.body.prepend(link);`);
    // The script clicks, so that no limit of a click is in the way on a busy computer.
    await page.evaluate(`document.querySelector('a[target=_blank]').click()`);
    await windowKept.promise;
    assert.deepEqual(reached(), []);
    assert.deepEqual(kept.filter((path) => path !== '/favicon.ico').sort(), ['/from-frame', '/from-page', '/from-window', '/socket']);
    await person.open(`${origin}/`);
    const theirs = person.scriptPage() as Page;
    await theirs.evaluate(`fetch('${elsewhere}/persons').catch(() => {})`);
    // A frame of another site, made once the guard stands, and a service worker ask under names of their own.
    await theirs.evaluate(`new Promise((done) => { const frame = document.createElement('iframe'); frame.onload = done; frame.src = '${beside}/hours'; document.body.append(frame); })`);
    await theirs.frames().find((one) => one.url().startsWith(beside))!.evaluate(`fetch('${elsewhere}/persons-frame').catch(() => {})`);
    await theirs.evaluate(`(async () => {
      await navigator.serviceWorker.register('/service-worker.js');
      const { active } = await navigator.serviceWorker.ready;
      await new Promise((done) => { navigator.serviceWorker.onmessage = done; active.postMessage('${elsewhere}/persons-worker'); });
    })()`);
    assert.deepEqual(reached(), ['/persons', '/persons-frame', '/persons-worker']);
    // Their own tab goes where the guarded one may not.
    assert.deepEqual(await person.open(`${elsewhere}/persons-page`), { came: true });
    await guarded.close();
    await person.close();
  });
  if (side === 'real') test('real browser: with only, a window that the page opens goes nowhere else either, and other tabs and frames do', async () => {
    await ready();
    const [guarded, person] = [await session.tab(), await session.tab()];
    const { origin, elsewhere, reachedElsewhere } = made;
    const before = reachedElsewhere!.length;
    let kept = Promise.withResolvers<string>();
    await guarded.guard(async () => true, () => {}, { opens: (address) => address.startsWith(origin) || address === 'about:blank', kept: (address) => kept.resolve(new URL(address).pathname) });
    const page = guarded.scriptPage() as { evaluate(code: string): Promise<unknown> };
    await guarded.open(`${origin}/`);
    await page.evaluate(`new Promise((done) => { const frame = document.createElement('iframe'); frame.onload = done; frame.src = '${elsewhere}/in-a-frame'; document.body.append(frame); })`);
    await page.evaluate(`window.open('${elsewhere}/from-window', '_blank', 'noopener')`);
    assert.equal(await kept.promise, '/from-window');
    // Also one that a frame opens, of the same site as the page or of another.
    type Framed = { frames(): { url(): string; evaluate(code: string): Promise<unknown> }[] };
    await page.evaluate(`new Promise((done) => { const frame = document.createElement('iframe'); frame.onload = done; frame.src = '/hours'; document.body.append(frame); })`);
    for (const [from, path] of [[`${origin}/hours`, '/from-inner'], [`${elsewhere}/in-a-frame`, '/from-outer']] as const) {
      kept = Promise.withResolvers();
      await (guarded.scriptPage() as Framed).frames().find((one) => one.url() === from)!.evaluate(`window.open('${elsewhere}${path}', '_blank', 'noopener')`);
      assert.equal(await kept.promise, path);
    }
    assert.deepEqual(await person.open(`${elsewhere}/persons-own`), { came: true });
    assert.deepEqual(reachedElsewhere!.slice(before).map((hit) => hit.path).filter((path) => path !== '/favicon.ico'), ['/in-a-frame', '/persons-own']);
    await guarded.close();
    await person.close();
  });
  if (side === 'real') test('real browser: a window stays the command\'s by its whole chain of openers, also after they closed', async () => {
    await ready();
    const { origin, elsewhere, reachedElsewhere } = made;
    const before = reachedElsewhere!.length;
    type Window = { evaluate(code: string): Promise<unknown>; waitForLoadState(): Promise<void>; waitForEvent(name: 'close'): Promise<unknown>; isClosed(): boolean; url(): string };
    type Root = Window & { context(): { waitForEvent(name: 'page', which?: (one: Window) => boolean): Promise<Window> } };
    for (const limit of ['only', 'address'] as const) for (const how of ['', 'noopener']) for (const when of ['at once', 'later']) {
      const guarded = await session.tab({ pid: process.pid });
      const kept = Promise.withResolvers<string>();
      const hear = (address: string) => { if (!address.endsWith('/favicon.ico')) kept.resolve(new URL(address).pathname); };
      await guarded.guard(async (address) => limit !== 'address' || !address.startsWith(elsewhere), hear,
        limit === 'only' ? { opens: (address) => address.startsWith(origin) || address === 'about:blank', kept: hear } : undefined);
      await guarded.open(`${origin}/`);
      const page = guarded.scriptPage() as Root;
      const path = `/orphan-${limit}-${how || 'opener'}-${when.replace(' ', '-')}`;
      const opens = page.context().waitForEvent('page');
      await page.evaluate(`window.first = window.open('/hours')`);
      const first = await opens;
      await first.waitForLoadState();
      if (when === 'at once') {
        await first.evaluate(`window.open('${elsewhere}${path}', '_blank', '${how}'); window.close()`).catch(() => { /* it closes itself */ });
      } else {
        const next = page.context().waitForEvent('page');
        const gone = first.waitForEvent('close');
        await first.evaluate(`window.open('/rules', '_blank', '${how}'); window.close()`).catch(() => { /* it closes itself */ });
        const second = await next;
        await second.waitForLoadState();
        await gone;
        await second.evaluate(`location.href = '${elsewhere}${path}'`);
      }
      assert.equal(await kept.promise, path);
      await guarded.close();
    }
    // What a window asks and connects to, once the one that opened it has closed at once.
    for (const how of ['', 'noopener']) {
      const guarded = await session.tab({ pid: process.pid });
      const kept: string[] = [];
      await guarded.guard(async (address) => !address.startsWith(elsewhere.replace('http', 'ws')) && !address.startsWith(elsewhere), (address) => { kept.push(new URL(address).pathname); });
      await guarded.open(`${origin}/`);
      const page = guarded.scriptPage() as Root;
      const opens = page.context().waitForEvent('page');
      await page.evaluate(`window.first = window.open('/hours')`);
      const first = await opens;
      await first.waitForLoadState();
      const next = page.context().waitForEvent('page', (one: Window) => one !== first && one.url().endsWith('/rules'));
      await first.evaluate(`window.open('/rules', '_blank', '${how}'); window.close()`).catch(() => { /* it closes itself */ });
      const second = await next;
      await second.waitForLoadState();
      await second.evaluate(`fetch('${elsewhere}/orphan-asks').catch(() => {})`);
      await second.evaluate(`new Promise((done) => { const socket = new WebSocket('${elsewhere.replace('http', 'ws')}/orphan-socket'); socket.onclose = socket.onopen = done; })`);
      assert.deepEqual(kept.filter((one) => one !== '/favicon.ico').sort(), ['/orphan-asks', '/orphan-socket'], how || 'with its opener');
      await guarded.close();
    }
    assert.deepEqual(reachedElsewhere!.slice(before).map((hit) => hit.path).filter((path) => path !== '/favicon.ico'), []);
  });
  if (side === 'real') test('real browser: a tab that closes takes the windows that it opened, one that is not yet reported too', async () => {
    await ready();
    const tab = await session.tab({ pid: process.pid });
    await tab.open(`${made.origin}/`);
    const page = tab.scriptPage() as { evaluate(code: string): Promise<unknown> };
    await page.evaluate(`const one = window.open('/hours'); window.open('/hours', '_blank', 'noopener'); one.open('/rules');`);
    await tab.close();
    const later = await made.browser.running('p') as Session;
    assert.equal(later.tabCount(), 0);
    await later.leave();
  });
  test(`${side} browser: a later command closes the tabs of one that is gone, and no other`, async () => {
    await ready();
    const [gone, here] = [{ pid: 2 ** 30 }, { pid: process.pid }];
    const theirs = await session.tab(gone);
    const mine = await session.tab(here);
    const person = await session.tab();
    const later = await made.browser.running('p') as Session;
    await later.closeAbandoned(async (owner) => owner.pid === here.pid);
    assert.equal(later.tabCount(), 2);
    await assert.rejects(theirs.title());
    await later.leave();
    await mine.close();
    await person.close();
  });
  test(`${side} browser: whether it runs and answers is told without touching its tabs`, async () => {
    await ready();
    const before = session.tabCount();
    assert.equal(await made.browser.look('p'), 'runs');
    assert.equal(await made.browser.look('never'), 'none');
    assert.equal(session.tabCount(), before);
  });
  test(`${side} browser: a tab says when it is gone, also with the browser`, async () => {
    await ready();
    const [one, other] = [await session.tab(), await session.tab()];
    const [first, second] = [one.gone(), other.gone()];
    await one.close();
    await first;
    await made.browser.end('p');
    await second;
    await session.leave();
    await made.browser.start('p', false, () => {});
    session = await made.browser.running('p') as Session;
    await session.closeRestored();
  });
  test(`${side} browser: a session cookie outlives the last tab`, async () => {
    await ready();
    await session.closeRestored();
    const tab = await session.tab();
    await tab.open(`${made.origin}/sign-in`);
    await tab.ask({ address: `${made.origin}/sign-in`, method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: String(new URLSearchParams(village.site.account)), credentials: 'same-origin' });
    await tab.close();
    assert.equal(session.tabCount(), 0);
    const again = await session.tab();
    await again.open(`${made.origin}/loans`);
    assert.equal(again.address(), `${made.origin}/loans`);
    await again.close();
  });
  test(`${side} browser: a tab that was open when the browser ended does not come back with the next one`, async () => {
    await ready();
    const left = await session.tab();
    await left.open(`${made.origin}/hours`);
    await session.leave();
    await made.browser.end('p');
    await made.browser.start('p', false, () => {});
    session = await made.browser.running('p') as Session;
    await session.closeRestored();
    const own = await session.tab();
    await own.open(`${made.origin}/`);
    assert.equal(session.tabCount(), 1);
    await own.close();
  });
  test(`${side} browser: without a window a page sees an ordinary browser, in the language it was given`, async () => {
    await ready();
    const restart = async (language: string) => {
      await session.leave();
      await made.browser.end('p');
      await made.browser.start('p', false, () => {}, language);
      session = await made.browser.running('p') as Session;
      await session.closeRestored();
    };
    const seen = async () => {
      const tab = await session.tab();
      await tab.open(`${made.origin}/seen`);
      const { text } = await tab.text();
      await tab.close();
      return text;
    };
    const own = await seen();
    assert.match(own, /^automated: false; language: \S+; agent: Mozilla\/5\.0 \(.*Chrome\/\d+\.0\.0\.0 Safari\/537\.36$/);
    assert.doesNotMatch(own, /Headless/);
    await restart('pl');
    assert.match(await seen(), /language: pl;/);
  });
  test(`${side} browser: a session cookie survives the end of the browser`, async () => {
    await ready();
    const tab = await session.tab();
    await tab.open(`${made.origin}/sign-in`);
    const signsIn = await tab.ask({ address: `${made.origin}/sign-in`, method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: String(new URLSearchParams(village.site.account)), credentials: 'same-origin' });
    assert.ok(signsIn.came);
    await tab.close();
    await session.leave();
    await made.browser.end('p');
    await made.browser.start('p', false, () => {});
    session = await made.browser.running('p') as Session;
    await session.closeRestored();
    const again = await session.tab();
    await again.open(`${made.origin}/loans`);
    assert.equal(again.address(), `${made.origin}/loans`);
    await again.close();
  });
}

contract('simulated', async () => {
  // The one redirect of the village leads to its made-up partner; a real one to the second server.
  const computer = makeComputer({ pace: makePace(), site: village.site, origin: village.origin, elsewhere: village.elsewhere, sibling: village.sibling, now: 0 });
  const place = await simulatedQueue(computer, 1).join('p', 'contract', false);
  await place.hold();
  computer.closedToPages.add('/closed');
  const led = (to: string) => ({ redirect: to });
  computer.site = { ...computer.site, routes: { ...computer.site.routes,
    '/api/moved-for-good': led(`${village.elsewhere}/taken`), '/api/away-and-back': led(`${village.elsewhere}/back`), '/back': led(`${village.origin}/api/hours`) } };
  const read = () => computer.reached.filter((one) => new URL(one.address).pathname === '/api/read');
  return { browser: simulatedBrowser(computer, 1), origin: village.origin, elsewhere: village.elsewhere, async left() { assert.deepEqual(read(), []); },
    heard: () => computer.reached.map(({ address, headers = {} }) => `${address.startsWith(village.elsewhere) ? 'elsewhere ' : ''}${new URL(address).pathname} ${headers['x-tool-key'] ? 'with' : 'without'} it`) };
});

const options = (home: string) => ({ home, browsers: borrowedBrowsers(), clock: systemClock(10), quietMs: 50, env: process.env });
const profileIn = (home: string, name: string) => {
  const folder = join(home, 'data', 'local', 'profiles', name);
  mkdirSync(folder, { recursive: true });
  return folder;
};

const ends: (() => unknown)[] = [];
contract('real', async () => {
  const home = scratch({ after: (end) => ends.push(end) });
  profileIn(home, 'p');
  const server = await serve(village);
  server.lead('/api/hop', `${server.elsewhere}/taken`);
  server.lead('/sends-on', `${server.elsewhere}/taken`);
  server.lead('/api/moved-for-good', `${server.elsewhere}/taken`, 301);
  server.lead('/api/post-away', `${server.elsewhere}/posted`, 307);
  server.lead('/api/away-and-back', `${server.elsewhere}/back`);
  server.lead('elsewhere/back', `${server.origin}/api/hours`);
  ends.push(() => server.close());
  const left = async (path: string) => {
    // By events: the browser gives up what the page still waited for, and the page never says that it has loaded.
    await server.abandoned(path === '/inbox' ? '/never/picture' : '/never/desk-picture');
    assert.deepEqual(server.hits.filter((hit) => hit.path === '/api/read'), []);
  };
  const told = (one: { path: string; headers: Record<string, string> }, where: string) => `${where}${one.path} ${one.headers['x-tool-key'] ? 'with' : 'without'} it`;
  let seen = [0, 0];
  const all: string[] = [];
  // In the order they came: each server writes down its own.
  const heard = () => {
    // A preflight names the headers and carries none.
    const [main, other] = [server.hits.slice(seen[0]), server.elsewhereHits.slice(seen[1])].map((hits) => hits.filter((one) => one.method !== 'OPTIONS'));
    seen = [server.hits.length, server.elsewhereHits.length];
    all.push(...main.map((one) => told(one, '')), ...other.map((one) => told(one, 'elsewhere ')));
    return all;
  };
  return { left, heard, hits: server.hits, browser: chromiumBrowser({ ...options(home), clickMs: 1000 }), origin: server.origin, elsewhere: server.elsewhere, reachedElsewhere: server.elsewhereHits };
});

after(async () => { for (const end of ends.reverse()) await end(); });

// Windows open only where somebody says the screen is nobody's: never by DISPLAY alone, which a desktop has too.
const NO_SCREEN = process.env.CONCIERGE_VIRTUAL_SCREEN ? false : 'no virtual screen';

test('real browser: with a window a page sees what it sees without one', { skip: NO_SCREEN }, async (t) => {
  const home = scratch(t);
  profileIn(home, 'p');
  const server = await serve(village);
  t.after(() => server.close());
  const browser = chromiumBrowser(options(home));
  const seen: string[] = [];
  for (const window of [false, true]) {
    assert.equal(await browser.start('p', window, () => {}), true);
    const session = await browser.running('p') as Session;
    const tab = await session.tab();
    await tab.open(`${server.origin}/seen`);
    seen.push((await tab.text()).text);
    await tab.close();
    await session.leave();
    await browser.end('p');
  }
  assert.match(seen[1]!, /^automated: false;/);
  assert.equal(seen[0], seen[1]);
});

test('real browser: a start is written down at once, so one that is cut can be found and ended', async (t) => {
  const home = scratch(t);
  const state = join(profileIn(home, 'cut'), 'concierge.json');
  const file = neverReady(home);
  const browser = chromiumBrowser({ ...options(home), executable: file, env: marked });
  const starting = browser.start('cut', false, () => {});
  await looked(() => existsSync(state) && JSON.parse(readFileSync(state, 'utf8')).pid > 0, 'the browser written down');
  const { pid, ws } = JSON.parse(readFileSync(state, 'utf8')) as { pid: number; ws: null };
  assert.equal(ws, null);
  await looked(() => existsSync(`${file}.env`), 'its environment');
  assert.notEqual(Number(readFileSync(`${file}.parent`, 'utf8')), process.pid, 'it is nobody\'s child of ours');
  // The shell that starts it says where it is, and how deep.
  const ofTheShell = ['PWD', 'SHLVL', '_'];
  assert.deepEqual(got(JSON.parse(readFileSync(`${file}.env`, 'utf8'))).filter((name) => !ofTheShell.includes(name)), carriedNames.toSorted());
  assert.equal(await browser.running('cut'), null);
  assert.equal(await browser.look('cut'), 'none');
  assert.equal(await browser.fetched(), true);
  assert.equal(await browser.end('cut'), true);
  assert.equal(await starting, false);
  assert.equal(lives(pid), false);
});

test('real browser: what would put something of its own on the screen is switched off, also with a profile that has it set', async (t) => {
  const home = scratch(t);
  const folder = profileIn(home, 'p');
  writeFileSync(join(folder, 'Local State'), JSON.stringify({ omnibox_everywhere: { background_mode: true, launch_on_startup: true } }));
  const browser = chromiumBrowser(options(home));
  t.after(() => browser.end('p'));
  assert.equal(await browser.start('p', false, () => {}), true);
  const { pid } = JSON.parse(readFileSync(join(folder, 'concierge.json'), 'utf8')) as { pid: number };
  const command = execFileSync('ps', ['-ww', '-o', 'command=', '-p', String(pid)], { encoding: 'utf8' });
  // Chromium reads only the last of these switches.
  const lists = [...command.matchAll(/ --disable-features=(\S+)/g)];
  assert.equal(lists.length, 1);
  const off = lists[0]![1]!.split(',');
  for (const name of ['OmniboxEverywhere', 'Glic', 'Dictation', 'MemoryBanks', 'HardwareMediaKeyHandling', 'Translate']) assert.ok(off.includes(name), name);
});

test('real browser: a state file that is empty or half is read as none, and the browser that runs is not lost', async (t) => {
  const home = scratch(t);
  const state = join(profileIn(home, 'p'), 'concierge.json');
  const browser = chromiumBrowser(options(home));
  writeFileSync(join(home, 'data', 'local', 'chromium-cannot-start.json'), '{"why":"an old failure"}');
  assert.equal(await browser.failure(), 'an old failure');
  assert.equal(await browser.start('p', false, () => {}), true);
  assert.equal(await browser.failure(), null, 'a good start takes the note away');
  const { pid } = JSON.parse(readFileSync(state, 'utf8')) as { pid: number };
  writeFileSync(state, '');
  const session = await browser.running('p');
  assert.ok(session && !('silent' in session));
  await session.leave();
  writeFileSync(state, '{"pid":');
  assert.equal(await browser.end('p'), true);
  assert.equal(lives(pid), false);
});

test('real browser: a Chromium that lacks a system library says which, and what brings it', async (t) => {
  const home = scratch(t);
  profileIn(home, 'p');
  const exe = join(home, 'chromium');
  writeFileSync(exe, '#!/bin/sh\necho "$0: error while loading shared libraries: libnone.so.1: cannot open shared object file" >&2\nexit 127\n');
  chmodSync(exe, 0o700);
  const notes: string[] = [];
  assert.equal(await chromiumBrowser({ ...options(home), executable: exe }).start('p', false, (line) => notes.push(line)), false);
  assert.match(notes.join('\n'), /libnone\.so\.1.*npx playwright-core install-deps chromium/);
  assert.equal(await chromiumBrowser(options(home)).failure(), notes.at(-1));
});

test('real browser: a Chromium that has no sandbox it may use says what allows one, and never to switch it off', async (t) => {
  const home = scratch(t);
  profileIn(home, 'p');
  const exe = join(home, 'chromium');
  writeFileSync(exe, '#!/bin/sh\necho "$*" >> "$0.args"\necho "FATAL:zygote_host_impl_linux.cc] No usable sandbox! If you want to live on the edge use --no-sandbox." >&2\nkill -TRAP $$\n');
  chmodSync(exe, 0o700);
  const notes: string[] = [];
  assert.equal(await chromiumBrowser({ ...options(home), executable: exe }).start('p', false, (line) => notes.push(line)), false);
  assert.match(notes.join('\n'), /no sandbox it may use.*AppArmor.*userns.*user namespaces/);
  assert.doesNotMatch(notes.join('\n'), /--no-sandbox/);
  // The start that only hears the reason asks no keyring of the computer either.
  const keyring = process.platform === 'darwin' ? '--use-mock-keychain' : '--password-store=basic';
  const starts = readFileSync(`${exe}.args`, 'utf8').trim().split('\n');
  assert.deepEqual(starts.map((args) => args.split(' ').includes(keyring)), [true, true]);
});

test('real browser: a start that ends while a browser of the profile runs does not start Chromium again to ask why', async (t) => {
  const home = scratch(t);
  profileIn(home, 'p');
  const exe = join(home, 'chromium');
  // It leaves a process that holds the profile's lock, as a browser does that was there already.
  writeFileSync(exe, `#!/bin/sh\necho >> "$0.runs"\n'${neverReady(home)}' "$1" >/dev/null 2>&1 &\necho $! > "$0.pid"\nln -s "made-up-$!" "\${1#*=}/SingletonLock"\necho "error while loading shared libraries: libnone.so.1: none" >&2\nexit 127\n`);
  chmodSync(exe, 0o700);
  const notes: string[] = [];
  assert.equal(await chromiumBrowser({ ...options(home), executable: exe }).start('p', false, (line) => notes.push(line)), false);
  process.kill(Number(readFileSync(`${exe}.pid`, 'utf8')));
  assert.deepEqual([notes, readFileSync(`${exe}.runs`, 'utf8')], [[], '\n']);
});

test('real browser: ending a profile leaves the process of a profile with a longer name alone', async (t) => {
  const home = scratch(t);
  profileIn(home, 'a');
  const longer = profileIn(home, 'a-b');
  const file = neverReady(home);
  const other = chromiumBrowser({ ...options(home), executable: file });
  const starting = other.start('a-b', false, () => {});
  const written = join(longer, 'concierge.json');
  await looked(() => existsSync(written) && JSON.parse(readFileSync(written, 'utf8')).pid > 0, 'the other written down');
  const { pid } = JSON.parse(readFileSync(join(longer, 'concierge.json'), 'utf8')) as { pid: number };
  writeFileSync(join(home, 'data', 'local', 'profiles', 'a', 'concierge.json'), JSON.stringify({ pid, window: false, ws: 'ws://127.0.0.1:9/none' }));
  assert.equal(await other.look('a'), 'none');
  assert.equal(existsSync(join(home, 'data', 'local', 'profiles', 'a', 'concierge.json')), true);
  assert.equal(await other.running('a'), null);
  await other.end('a');
  assert.equal(lives(pid), true);
  await other.end('a-b');
  await starting;
});
