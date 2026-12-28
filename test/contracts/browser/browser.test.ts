import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test, { after } from 'node:test';
import { makePace } from '../../../sim/pace.ts';
import { simulatedBrowser } from '../../../sim/ports/browser/browser.ts';
import { simulatedQueue } from '../../../sim/ports/browser/queue.ts';
import { makeComputer } from '../../../sim/ports/computer.ts';
import { serve } from '../../../sim/server/server.ts';
import { village } from '../../../sim/worlds/village.ts';
import { chromiumBrowser } from '../../../src/browser/adapters/browser/chromium.ts';
import type { Answered, Browser, Session, Tab } from '../../../src/browser/ports/browser.ts';
import { systemClock } from '../../../src/shared/adapters/clock/system.ts';
import { borrowedBrowsers, lives, looked, neverReady, scratch } from '../../driver/real.ts';

type Side = { browser: Browser; origin: string; elsewhere: string };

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

  on('a script gets a page that goes where it is told, and is heard', async (tab, at) => {
    const heard: string[] = [];
    tab.listen({ asked: (request) => heard.push(request.address) });
    const page = tab.scriptPage() as { goto(address: string): Promise<unknown>; url(): string; title(): Promise<string> };
    await page.goto(at('/hours'));
    assert.deepEqual([page.url(), await page.title()], [at('/hours'), 'Hours']);
    assert.ok(heard.includes(at('/hours')));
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
  const computer = makeComputer({ pace: makePace(), site: village.site, origin: village.origin, elsewhere: village.elsewhere, now: 0 });
  const place = await simulatedQueue(computer, 1).join('p', 'contract', false);
  await place.hold();
  return { browser: simulatedBrowser(computer, 1), origin: village.origin, elsewhere: village.elsewhere };
});

const options = (home: string) => ({ home, browsers: borrowedBrowsers(), clock: systemClock(10), quietMs: 50 });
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
  ends.push(() => server.close());
  return { browser: chromiumBrowser({ ...options(home), clickMs: 1000 }), origin: server.origin, elsewhere: server.elsewhere };
});

after(async () => { for (const end of ends.reverse()) await end(); });

test('real browser: a start is written down at once, so one that is cut can be found and ended', async (t) => {
  const home = scratch(t);
  const state = join(profileIn(home, 'cut'), 'concierge.json');
  const browser = chromiumBrowser({ ...options(home), executable: neverReady(home) });
  const starting = browser.start('cut', false, () => {});
  await looked(() => existsSync(state), 'the browser written down');
  const { pid, ws } = JSON.parse(readFileSync(state, 'utf8')) as { pid: number; ws: null };
  assert.equal(ws, null);
  assert.equal(await browser.running('cut'), null);
  assert.equal(await browser.end('cut'), true);
  assert.equal(await starting, false);
  assert.equal(lives(pid), false);
});

test('real browser: a state file that is empty or half is read as none, and the browser that runs is not lost', async (t) => {
  const home = scratch(t);
  const state = join(profileIn(home, 'p'), 'concierge.json');
  const browser = chromiumBrowser(options(home));
  assert.equal(await browser.start('p', false, () => {}), true);
  const { pid } = JSON.parse(readFileSync(state, 'utf8')) as { pid: number };
  writeFileSync(state, '');
  const session = await browser.running('p');
  assert.ok(session && !('silent' in session));
  await session.leave();
  writeFileSync(state, '{"pid":');
  assert.equal(await browser.end('p'), true);
  assert.equal(lives(pid), false);
});

test('real browser: ending a profile leaves the process of a profile with a longer name alone', async (t) => {
  const home = scratch(t);
  profileIn(home, 'a');
  const longer = profileIn(home, 'a-b');
  const file = neverReady(home);
  const other = chromiumBrowser({ ...options(home), executable: file });
  const starting = other.start('a-b', false, () => {});
  await looked(() => existsSync(join(longer, 'concierge.json')), 'the other written down');
  const { pid } = JSON.parse(readFileSync(join(longer, 'concierge.json'), 'utf8')) as { pid: number };
  writeFileSync(join(home, 'data', 'local', 'profiles', 'a', 'concierge.json'), JSON.stringify({ pid, window: false, ws: 'ws://127.0.0.1:9/none' }));
  assert.equal(await other.running('a'), null);
  await other.end('a');
  assert.equal(lives(pid), true);
  await other.end('a-b');
  await starting;
});
