import assert from 'node:assert/strict';
import test from 'node:test';
import { binaryOf, openWorld, type World } from '../../sim/world.ts';
import { village } from '../../sim/worlds/village.ts';

const at = (path: string) => `${village.origin}${path}`;
const FILES = 'http://files.hollowmere.example';
const KEYED = { like: '/api/tools', page: at('/tools') };

type Answer = { status: number; ok: boolean; bytes?: Uint8Array; text?: string; json(): { messages: { pictures: string[] }[] } };
type Tools = { call(address: string, options?: object): Promise<Answer>; page: { goto(address: string): Promise<unknown> }; log(line: unknown): void };

/** Runs `body` as a learned script and gives the finished command. */
async function script(world: World, body: (tools: Tools) => unknown, { to = [] as string[], argv = [] as string[], far = [] as string[] } = {}) {
  world.learn('job', (tools) => body(tools as unknown as Tools), { to });
  return world.run('run', ...far, 'home', 'job', ...argv);
}
const world = (profiles?: string[]) => openWorld({ description: village, ...(profiles ? { profiles } : {}) });
const reachedAt = (made: World, address: string) => made.computer.reached.filter((one) => one.address === address);
const path = (made: World, name: string) => made.computer.reached.filter((one) => new URL(one.address).pathname === name);
const route = (made: World, name: string, to: object) => { made.computer.site = { ...made.computer.site, routes: { ...made.computer.site.routes, [name]: to as never } }; };

test('bytes come as they are, from the page and without one, some megabytes too', async () => {
  const made = await world();
  const got: Answer[] = [];
  const ran = await script(made, async ({ call, page }) => {
    await page.goto(at('/tools'));
    got.push(await call(at('/api/photo'), { as: 'bytes' }));
    got.push(await call(at('/api/photo'), { as: 'bytes', ...KEYED }));
  });
  assert.equal(ran.code, 0, ran.err);
  for (const one of got) {
    assert.ok(Buffer.from(one.bytes!).equals(binaryOf(3_000_000)));
    assert.equal(one.text, undefined);
  }
});

test('a 403 or a 404 that the script takes comes back, and the third 403 in a row ends the run', async () => {
  const made = await world();
  const seen: number[] = [];
  const asks = (...paths: string[]) => async ({ call }: Tools) => { for (const one of paths) seen.push((await call(at(one), { take: [403, 404] })).status); };
  assert.equal((await script(made, asks('/api/locked', '/api/locked', '/api/hours', '/api/locked', '/nothing', '/api/locked', '/api/locked'))).code, 0);
  assert.deepEqual(seen, [403, 403, 200, 403, 404, 403, 403]);
  seen.length = 0;
  const third = await script(made, asks('/api/locked', '/api/locked', '/api/locked', '/api/hours'));
  assert.equal(third.code, 4, third.err);
  assert.match(third.err, /403 3 times in a row/);
  assert.deepEqual(seen, [403, 403]);
});

test('take is for 403 and 404 alone, and a 401, a 429 or a captcha is about the whole site', async () => {
  const made = await world();
  for (const [address, options, code] of [
    ['/unauthorised', { take: [403] }, 4], ['/api/busy', { take: [403, 404] }, 4], ['/captcha', { take: [403, 404] }, 4],
    ['/api/locked', { take: [404] }, 4], ['/api/hours', { take: [401] }, 1],
  ] as const) {
    const ran = await script(made, async ({ call }) => { await call(at(address), options); });
    assert.equal(ran.code, code, `${address}: ${ran.err}`);
  }
});

test('a 401 of a second host that to names comes back when the script takes it, and no other 401 does', async () => {
  const made = await world();
  const SIDE = village.sibling;
  route(made, '/closed-file', { status: 401 });
  route(made, '/away-and-home', { redirect: at('/closed-file') });
  const seen: number[] = [];
  const taken = await script(made, async ({ call, page }) => {
    seen.push((await call(`${SIDE}/closed-file`, { ...KEYED, to: SIDE, take: [401] })).status);
    await page.goto(at('/tools'));
    seen.push((await call(`${SIDE}/closed-file`, { like: '/api/tools', to: SIDE, take: [401] })).status);
    seen.push((await call(at('/api/hours'), KEYED)).status);
  }, { to: [SIDE] });
  assert.equal(taken.code, 0, taken.err);
  assert.deepEqual(seen, [401, 401, 200]);
  for (const [address, options] of [
    [at('/closed-file'), { ...KEYED, to: SIDE, take: [401] }],
    [at('/closed-file'), { ...KEYED, to: village.origin, take: [401] }],
    [`${SIDE}/away-and-home`, { ...KEYED, to: SIDE, take: [401] }],
    [`${SIDE}/closed-file`, { ...KEYED, to: SIDE, take: [403] }],
  ] as const) {
    const ran = await script(made, async ({ call }) => { await call(address, options); }, { to: [SIDE, village.origin] });
    assert.equal(ran.code, 4, `${address} ${JSON.stringify(options)}: ${ran.err}`);
  }
});

test('to sends the copied headers to the one site the script names, with a page and without one', async () => {
  const made = await world();
  for (const to of [FILES, 'http://*.hollowmere.example']) {
    const ran = await script(made, async ({ call, page }) => {
      await call(`${FILES}/one`, { ...KEYED, to });
      await call(`${FILES}/two`, { ...KEYED, to });
      await page.goto(at('/tools'));
      await call(`${FILES}/three`, { like: '/api/tools', to });
    }, { to: [FILES] });
    assert.equal(ran.code, 0, ran.err);
  }
  const sent = made.computer.reached.filter((one) => one.address.startsWith(FILES));
  assert.equal(sent.length, 6);
  assert.ok(sent.every((one) => one.headers!['x-tool-key'] === village.copied));
});

test('to is one site or the subdomains of one, https unless the page is http, and no star alone or before a public ending', async () => {
  const made = await world();
  for (const to of ['*', 'http://*', 'https://*.com', 'https://*.co.uk', 'https://*.example', `${FILES}/path`, 'files.hollowmere.example', `http://user@files.hollowmere.example`, 'http://a.example,http://b.example', ['http://a.example']]) {
    const ran = await script(made, async ({ call }) => { await call(`${FILES}/x`, { ...KEYED, to }); });
    assert.equal(ran.code, 1, `${String(to)}: ${ran.err}`);
    assert.match(ran.err, /to is one site/);
  }
  const bare = await script(made, async ({ call }) => { await call(`${FILES}/x`, { to: FILES }); });
  assert.match(bare.err, /to goes with like/);
  const secure = await script(made, async ({ call }) => { await call('https://files.hollowmere.example/x', { like: '/api/tools', page: 'https://tools.hollowmere.example/tools', to: FILES }); });
  assert.match(secure.err, /to is an https address/);
  assert.deepEqual(made.computer.reached.filter((one) => new URL(one.address).host === 'files.hollowmere.example'), []);
});

test('an address of a site that neither the page nor to names gets no copied header', async () => {
  const made = await world();
  for (const options of [KEYED, { ...KEYED, to: FILES }, { ...KEYED, to: 'http://*.files.example' }]) {
    const ran = await script(made, async ({ call }) => { await call(`${village.elsewhere}/x`, options); }, { to: [FILES] });
    assert.equal(ran.code, 1);
    assert.match(ran.err, /to another site/);
  }
  assert.deepEqual(reachedAt(made, `${village.elsewhere}/x`), []);
});

test('the pictures of a message get no copied header where its writer points, directly or by a redirect', async () => {
  const made = await world();
  const statuses: unknown[] = [];
  const ran = await script(made, async ({ call, log }) => {
    const options = { like: '/api/tools', page: at('/tools'), to: FILES };
    const [message] = (await call(at('/api/messages'), options)).json().messages;
    for (const picture of message!.pictures) {
      try { statuses.push((await call(new URL(picture, at('/')).href, options)).status); } catch (e) { log((e as Error).message); statuses.push('refused'); }
    }
  }, { to: [FILES] });
  assert.equal(ran.code, 0, ran.err);
  assert.deepEqual(statuses, ['refused', 200]);
  assert.deepEqual(reachedAt(made, `${village.elsewhere}/picture`), []);
  const [led] = reachedAt(made, `${village.elsewhere}/taken`);
  assert.equal(led!.headers!['x-tool-key'], undefined);
  assert.equal(path(made, '/api/moved')[0]!.headers!['x-tool-key'], village.copied);
});

test('a redirect of a POST that reads takes its body to no other site', async () => {
  const made = await world();
  route(made, '/api/away', { redirect: `${village.elsewhere}/take` });
  made.learn('job', async (tools) => {
    const { call, page } = tools as unknown as Tools;
    await page.goto(at('/tools'));
    await call(at('/api/away'), { like: '/api/tools', method: 'POST', body: 'x', reads: true });
  }, { reads: ['/api/away'] });
  assert.equal((await made.run('run', 'home', 'job')).code, 0);
  // A 302 turns it into a GET, which has no body to take along.
  assert.deepEqual(reachedAt(made, `${village.elsewhere}/take`).map((one) => [one.method, one.body, one.headers!['x-tool-key']]), [['GET', undefined, undefined]]);
});

test('a header of a script replaces the copied one however its name is written', async () => {
  const made = await world();
  const ran = await script(made, async ({ call }) => { await call(at('/api/hours'), { ...KEYED, headers: { 'X-Tool-Key': 'mine' } }); });
  assert.equal(ran.code, 0, ran.err);
  assert.deepEqual(path(made, '/api/hours').map((one) => Object.entries(one.headers!).filter(([name]) => /tool-key/i.test(name))), [[['x-tool-key', 'mine']]]);
});

test('a host in to is asked a second time without a page only when the page was not allowed to ask it', async () => {
  const made = await world();
  const api = village.sibling;
  const asks = async ({ call, page }: Tools) => { await page.goto(at('/tools')); await call(`${api}/loop`, { like: '/api/tools', to: api }); };
  route(made, '/loop', { redirect: `${api}/loop` });
  const ran = await script(made, asks, { to: [api] });
  assert.equal(ran.code, 1);
  assert.match(ran.err, /too many redirects/);
  assert.equal(reachedAt(made, `${api}/loop`).length, 5);
});

test('kept headers that run into a 403 which the script takes open the page once for new ones', async () => {
  const made = await world();
  const seen: number[] = [];
  made.learn('job', async (tools) => {
    const { call } = tools as unknown as Tools;
    for (const _ of [1, 2]) seen.push((await call(at('/api/hours'), { ...KEYED, take: [403] })).status);
  });
  const opened = () => made.computer.reached.filter((one) => one.navigation && one.address === at('/tools')).length;
  assert.equal((await made.run('run', 'home', 'job')).code, 0);
  route(made, '/api/hours', { status: 403 });
  assert.equal((await made.run('run', 'home', 'job')).code, 0);
  assert.deepEqual([seen.slice(2), opened()], [[403, 403], 2]);
});

test('from another computer to leads no nearer to this one than any address', async () => {
  const made = await world();
  made.computer.names.set('files.hollowmere.example', ['127.0.0.1']);
  const ran = await script(made, async ({ call }) => { await call(`${FILES}/x`, { ...KEYED, to: FILES }); }, { to: [FILES], argv: ['--out', 'far'], far: ['--asked-from-far', 'home'] });
  assert.equal(ran.code, 2, ran.err);
  assert.deepEqual(reachedAt(made, `${FILES}/x`), []);
});

for (const [what, open] of [['of the page', '/inbox'], ['of a worker', '/desk']] as const) {
  test(`a page is left at a request ${what}: it never loads, and marks nothing as read`, async () => {
    const made = await world();
    const like = open === '/inbox' ? '/never/inbox' : '/api/tools';
    const ran = await script(made, async ({ call }) => { await call(at('/api/hours'), { like, page: at(open) }); });
    assert.equal(ran.code, 0, ran.err);
    assert.deepEqual(path(made, '/api/read'), []);
    assert.equal(made.tabs(), 0);
  });
}

test('a page that sends nothing alike within a minute fails the run, and one that leads to a sign-in is signed out', async () => {
  const made = await world();
  const began = made.computer.now;
  const nothing = await script(made, async ({ call }) => { await call(at('/api/hours'), { like: '/api/none', page: at('/tools') }); });
  assert.equal(nothing.code, 1);
  assert.match(nothing.err, /sent nothing to an address like \/api\/none within a minute/);
  assert.equal(made.computer.now - began, 60_000);
  const out = await script(made, async ({ call }) => { await call(at('/api/hours'), { like: '/api/none', page: at('/loans') }); });
  assert.equal(out.code, 3, out.err);
});

test('a host that the page itself was led on to counts as the page’s own, also with kept headers', async () => {
  const made = await world();
  const APP = village.sibling;
  const STAR = 'http://*.hollowmere.example';
  route(made, '/moved-tools', { redirect: `${APP}/led-tools` });
  route(made, '/led-tools', { page: { title: 'Led', elements: [], loads: [{ method: 'GET', path: at('/api/tools?page=1'), headers: { 'x-tool-key': 'k' } }] } });
  route(made, '/closed-file', { status: 401 });
  const options = { like: '/api/tools', page: at('/moved-tools'), to: STAR };
  const closed = async ({ call }: Tools) => { await call(`${APP}/closed-file`, { ...options, take: [401] }); };
  const fresh = await script(made, closed, { to: [STAR] });
  assert.equal(fresh.code, 4, fresh.err);
  const open = await script(made, async ({ call }) => { await call(`${APP}/api/hours`, options); }, { to: [STAR] });
  assert.equal(open.code, 0, open.err);
  const kept = await script(made, closed, { to: [STAR] });
  assert.equal(kept.code, 4, kept.err);
});
