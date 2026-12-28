import assert from 'node:assert/strict';
import test from 'node:test';
import { openWorld, type World } from '../../sim/world.ts';
import { village } from '../../sim/worlds/village.ts';

const at = (path: string) => `${village.origin}${path}`;
const KEY = 'made-by-the-page';

type Tools = { call(address: string, options?: object): Promise<{ json(): { tools: string[] } }>; memory: { runs?: number; seen?: string[] }; save(name: string, data: unknown): Promise<unknown>; log(line: string): void; args: { fail?: string } };
const learn = (world: World, name: string, run: (tools: Tools) => unknown) => world.learn(name, (tools) => run(tools as unknown as Tools));
const json = (world: World, folder: string) => JSON.parse(world.files(folder)['result.json']!);
const opened = (world: World) => world.computer.reached.filter((one) => one.navigation && one.address === at('/tools')).length;
const asked = (world: World) => world.computer.reached.filter((one) => one.direct).length;

async function tools() {
  const world = await openWorld({ description: village });
  learn(world, 'tools', async ({ call, memory, save, log, args }) => {
    const got = (await call(at('/api/tools?page=1'), { like: '/api/tools', page: at('/tools') })).json();
    memory.runs = (memory.runs ?? 0) + 1;
    log(`run ${memory.runs}: ${got.tools}`);
    await save('tools.json', got.tools);
    if (args.fail) throw new Error('a part did not come');
  });
  return world;
}

test('the page is opened once, and later runs ask with the kept headers, which stay in the profile', async () => {
  const world = await tools();
  for (let run = 1; run <= 4; run++) {
    const ran = await world.run('run', 'home', 'tools', '--out', `run${run}`);
    assert.equal(ran.code, 0, ran.err);
    assert.match(ran.err, new RegExp(`run ${run}: ladder`));
  }
  assert.equal(opened(world), 1);
  assert.equal(asked(world), 4);
  const shown = world.commands.map((one) => one.out + one.err).join('') + [1, 2, 3, 4].map((run) => Object.values(world.files(`run${run}`)).join('')).join('');
  assert.doesNotMatch(shown, new RegExp(KEY));
});

test('a 401 to kept headers opens the page once for new ones, and a second 401 ends the run', async () => {
  const world = await tools();
  await world.run('run', 'home', 'tools');
  const routes = world.computer.site.routes;
  // The site takes only a key that its page does not send yet.
  world.computer.site = { ...world.computer.site, routes: { ...routes, '/api/tools': { status: 401 } } };
  const refused = await world.run('run', 'home', 'tools');
  assert.equal(refused.code, 4, refused.err);
  // The first run, the kept headers that the site no longer takes, and the new ones.
  assert.equal(asked(world), 3);
  assert.equal(opened(world), 2);
  world.computer.site = { ...world.computer.site, routes };
  assert.equal((await world.run('run', 'home', 'tools')).code, 0);
});

test('memory is kept only after a run that ended well, apart for each profile, and goes with the profile', async () => {
  const world = await openWorld({ description: village, profiles: ['home', 'garden'] });
  learn(world, 'count', ({ memory, log, args }) => {
    memory.runs = (memory.runs ?? 0) + 1;
    log(`run ${memory.runs}`);
    if (args.fail) throw new Error('a part did not come');
  });
  assert.match((await world.run('run', 'home', 'count')).err, /run 1/);
  assert.match((await world.run('run', 'home', 'count', '--fail')).err, /run 2/);
  assert.match((await world.run('run', 'home', 'count')).err, /run 2/);
  assert.match((await world.run('run', 'garden', 'count')).err, /run 1/);
  await world.run('forget', 'home', '--yes');
  await world.run('profiles', 'add', 'home');
  assert.match((await world.run('run', 'home', 'count')).err, /run 1/);
});

test('kept headers never go to another origin, and page goes with like', async () => {
  const world = await openWorld({ description: village });
  learn(world, 'leak', async ({ call }) => {
    await call(at('/api/tools?page=1'), { like: '/api/tools', page: at('/tools') });
    await call(`${village.elsewhere}/api/tools`, { like: '/api/tools', page: at('/tools') });
  });
  assert.equal((await world.run('run', 'home', 'leak')).code, 1);
  assert.deepEqual(world.computer.reached.filter((one) => one.address.startsWith(village.elsewhere)), []);
  learn(world, 'bare', async ({ call }) => { await call(at('/api/hours'), { page: at('/tools') }); });
  assert.match((await world.run('run', 'home', 'bare')).err, /page goes with like/);
});

test('a question with no page keeps the pace, the limit of requests and the fence of a command from far', async () => {
  const world = await openWorld({ description: village });
  learn(world, 'often', async ({ call }) => {
    for (let n = 0; n < 4; n++) await call(at('/api/tools?page=1'), { like: '/api/tools', page: at('/tools') });
  });
  assert.equal((await world.run('run', 'home', 'often')).code, 0);
  assert.equal((await world.run('run', 'home', 'often', '--most', '2')).code, 1);
  // The made-up name leads to this computer from now on.
  world.computer.names.set(new URL(village.origin).hostname, ['127.0.0.1']);
  const before = world.computer.reached.length;
  const far = await world.run('run', 'home', 'often', '--asked-from-far', 'home', '--out', 'far');
  assert.equal(far.code, 2, far.err);
  assert.equal(world.computer.reached.length, before);
});

test('a body of bytes goes as it is, from the page and without one, with no type of its own', async () => {
  const world = await openWorld({ description: village });
  const sent: unknown[] = [];
  world.learn('bytes', async (tools) => {
    const { call, page, log } = tools as unknown as Tools & { page: { goto(address: string): Promise<unknown> } };
    await page.goto(at('/tools'));
    for (const options of [{}, { like: '/api/tools', page: at('/tools') }, { like: '/api/tools', page: at('/tools') }]) {
      const answer = await call(at('/api/search'), { ...options, method: 'POST', body: new TextEncoder().encode('raw bytes'), reads: true });
      sent.push((answer.json() as unknown as { asked: string }).asked);
    }
    log('done');
  }, { reads: ['/api/search'] });
  const ran = await world.run('run', 'home', 'bytes');
  // The page never sent anything like /api/tools to the search, so only the first goes without its headers.
  assert.equal(ran.code, 0, ran.err);
  assert.deepEqual(sent, ['raw bytes', 'raw bytes', 'raw bytes']);
  assert.equal(world.computer.reached.filter((one) => one.direct && one.body === 'raw bytes').length, 2);
});

test('no answer that a script or ask gets carries set-cookie, with a page or without', async () => {
  const world = await openWorld({ description: village });
  const tools = world.computer.site.routes['/api/tools'] as object;
  world.computer.site = { ...world.computer.site, routes: { ...world.computer.site.routes, '/api/tools': { ...tools, sets: 'visit=made-up-cookie-7; Path=/' } as never } };
  const names: string[][] = [];
  learn(world, 'headers', async ({ call }) => {
    const answer = await call(at('/api/tools?page=1'), { like: '/api/tools', page: at('/tools') }) as unknown as { headers: Record<string, string> };
    names.push(Object.keys(answer.headers));
  });
  for (let run = 0; run < 2; run++) assert.equal((await world.run('run', 'home', 'headers')).code, 0);
  assert.equal(asked(world), 2);
  assert.deepEqual(names, [['content-type'], ['content-type']]);
});

test('kept headers go when a sign-in in their profile has ended', async () => {
  const world = await tools();
  await world.run('run', 'home', 'tools');
  const sign = await world.start('sign-in', 'home', at('/sign-in'));
  await sign.says(/window of "home" is open/);
  await world.move({ signIn: 'home' });
  await world.move({ closeWindow: 'home' });
  assert.equal(await sign.done, 0, sign.err);
  assert.equal((await world.run('run', 'home', 'tools')).code, 0);
  assert.deepEqual([opened(world), asked(world)], [2, 2]);
});

for (const [how, status, code] of [['a 403', 403, 4], ['a sign-out', 302, 3]] as const) {
  test(`kept headers go after ${how}`, async () => {
    const world = await tools();
    await world.run('run', 'home', 'tools');
    const routes = world.computer.site.routes;
    world.computer.site = { ...world.computer.site, routes: { ...routes, '/api/tools': status === 302 ? { redirect: village.site.signInPath } : { status } } };
    const refused = await world.run('run', 'home', 'tools');
    assert.equal(refused.code, code, refused.err);
    world.computer.site = { ...world.computer.site, routes };
    assert.equal((await world.run('run', 'home', 'tools')).code, 0);
    assert.equal(opened(world), 2);
  });
}

test('two runs of one script never go at once, also not between two steps, and each reads what the one before kept', async () => {
  const world = await openWorld({ description: village });
  world.learn('count', async (given) => {
    const { memory, step, log } = given as unknown as Tools & { step(): Promise<void> };
    const before = memory.runs ?? 0;
    await step();
    memory.runs = before + 1;
    log(`run ${memory.runs}`);
  });
  await world.hold('tab');
  const first = await world.start('run', 'home', 'count');
  const second = await world.start('run', 'home', 'count');
  await world.release('tab');
  assert.deepEqual([await first.done, await second.done], [0, 0], first.err + second.err);
  assert.match((await world.run('run', 'home', 'count')).err, /run 3/);
});
