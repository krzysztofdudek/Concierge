import assert from 'node:assert/strict';
import test from 'node:test';
import { openWorld, type World } from '../../sim/world.ts';
import { village } from '../../sim/worlds/village.ts';

const at = (path: string) => `${village.origin}${path}`;
const open = () => openWorld({ description: village });
const json = (world: World, folder: string) => JSON.parse(world.files(folder)['result.json']!);
const asked = (world: World, part: string) => world.computer.reached.filter((one) => one.address.includes(part));

type Tools = {
  page: { goto(address: string): Promise<unknown> };
  call(address: string, options?: { like?: string; method?: string; body?: unknown; reads?: boolean }): Promise<{ json(): { tools: string[]; asked: string } }>;
  step(): Promise<void>;
  save(name: string, data: unknown): Promise<unknown>;
  log(line: string): void;
  args: Record<string, unknown>;
};
const learn = (world: World, name: string, run: (tools: Tools) => unknown, more: { about?: string; reads?: string[] } = {}) => world.learn(name, (tools) => run(tools as unknown as Tools), more);

test('a script calls like the page, and the first refusal ends the run', async () => {
  const world = await open();
  learn(world, 'tools', async ({ page, call, save }) => {
    await page.goto(at('/tools'));
    save('tools.json', (await call('/api/tools?page=1', { like: '/api/tools' })).json().tools);
    try { await call('/api/locked'); } catch {
      // A script that goes on after a refusal gets nowhere.
    }
    await call('/api/hours');
  });
  const ran = await world.run('run', 'home', 'tools', '--out', 'tools');
  assert.equal(ran.code, 4, ran.err);
  assert.match(ran.err, /refused \(403\).*without a window/);
  assert.equal(asked(world, '/api/locked').length, 1);
  assert.equal(asked(world, '/api/hours').length, 1, 'only the page itself asked for the hours');
  assert.match(world.files('tools')['tools.json']!, /ladder/);
  assert.match(json(world, 'tools').missing[0], /refused \(403\)/);
  assert.match(json(world, 'tools').missing[1], /locked answered 403/);
  assert.equal(world.tabs(), 0);
});

test('headers copied from the page do not go to another site', async () => {
  const world = await open();
  learn(world, 'leak', async ({ page, call }) => {
    await page.goto(at('/tools'));
    await call(`${village.elsewhere}/take`, { like: '/api/tools' });
  });
  assert.equal((await world.run('run', 'home', 'leak')).code, 1);
  assert.deepEqual(asked(world, village.elsewhere), []);
});

test('call posts only when the script says that it reads', async () => {
  const world = await open();
  learn(world, 'post', async ({ page, call, log }) => {
    await page.goto(at('/'));
    log((await call('/api/search', { method: 'POST', body: { q: 1 }, reads: true })).json().asked);
    await call('/api/search', { method: 'POST', body: { q: 2 } });
  }, { reads: ['/api/search'] });
  const ran = await world.run('run', 'home', 'post');
  assert.equal(ran.code, 1);
  assert.match(ran.err, /\{"q":1\}[\s\S]*reads: true/);
  assert.equal(asked(world, '/api/search').length, 1);
});

test('a flag without a value, and secrets in what a script returns, still leave a clean result.json', async () => {
  const world = await open();
  learn(world, 'back', ({ args }) => ({ password: args.password, next: 'https://a.example/x?ticket=made-up-000', missing: [{ token: 'made-up-000' }] }));
  const ran = await world.run('run', 'home', 'back', '--password', '--note', 'token=made-up-000', '--from=3', '--out', 'back');
  assert.equal(ran.code, 0, ran.err);
  assert.doesNotMatch(world.files('back')['result.json']!, /made-up-000/);
  assert.equal(json(world, 'back').asked.args.password, true);
  assert.equal(json(world, 'back').asked.args.from, '3');
});

test('a script that a defect stops mid-way leaves result.json', async () => {
  const world = await open();
  learn(world, 'any', () => null);
  world.computer.faults.add('tab');
  assert.equal((await world.run('run', 'home', 'any', '--out', 'any')).code, 1);
  assert.match(json(world, 'any').missing[0], /tab broke/);
});

test('scripts lists the learned ones', async () => {
  const world = await open();
  learn(world, 'post', () => null, { about: '# post\n\n**Does:** tries post.\n\n**Page:** https://a.example/post\n' });
  assert.match((await world.run('scripts')).out, /post\n {4}https:\/\/a\.example\/post\n {4}tries post\./);
});

/** A script that waits where the test tells it to, before and after a step. */
async function paused() {
  const world = await open();
  const inside = Promise.withResolvers<void>();
  const before = Promise.withResolvers<void>();
  const stepped = Promise.withResolvers<void>();
  const after = Promise.withResolvers<void>();
  learn(world, 'long', async ({ step }) => {
    inside.resolve();
    await before.promise;
    await step();
    stepped.resolve();
    await after.promise;
  });
  const script = await world.start('run', 'home', 'long');
  await inside.promise;
  return { world, script, before, stepped, after };
}

test('step lets a waiting command in, and takes the browser back', async () => {
  const { world, script, before, stepped, after } = await paused();
  const look = await world.start('look', 'home', at('/'));
  await look.says(/waits for the browser: run long/);
  before.resolve();
  assert.equal(await look.done, 0, look.err);
  await stepped.promise;
  assert.equal(script.code, null);
  after.resolve();
  assert.equal(await script.done, 0, script.err);
});

for (const [name, ...command] of [['closing', 'close', 'home'], ['a window to sign in', 'sign-in', 'home', at('/sign-in')]] as const) {
  test(`${name} lets a script that waits between its steps finish first`, async () => {
    const { world, script, before, stepped, after } = await paused();
    const [browser] = world.browsers('home');
    const other = await world.start(...command);
    await other.says(/waits for the browser: run long/);
    before.resolve();
    await stepped.promise;
    assert.deepEqual(world.browsers('home'), [browser]);
    assert.equal(browser?.alive, true);
    after.resolve();
    assert.equal(await script.done, 0, script.err);
    if (name !== 'closing') {
      await world.move({ signIn: 'home' });
      await world.move({ closeWindow: 'home' });
    }
    assert.equal(await other.done, 0, other.err);
    assert.equal(browser?.alive, false);
  });
}

for (const [how, move] of [['the browser is killed', { killBrowser: 'home' }], ['the person closes the window', { closeWindow: 'home' }]] as const) {
  test(`a script that waits on a promise of its own ends as failed when ${how}`, async () => {
    const world = await open();
    world.computer.config = { profiles: { home: { window: true } } };
    learn(world, 'waits', async ({ log }) => {
      log('inside');
      await new Promise(() => {});
    });
    const running = await world.start('run', 'home', 'waits', '--out', 'waits');
    await running.says(/inside/);
    await world.move(move);
    assert.equal(running.code, 1, running.err);
    assert.match(running.err, /^concierge: the tab of the script is gone.*$/m);
    assert.match(json(world, 'waits').missing[0], /tab of the script is gone/);
  });
}

test('of an error that a script threw only the first line is shown', async () => {
  const world = await open();
  learn(world, 'throws', async () => { throw new Error('locator.click: Timeout\nCall log:\n  - waiting'); });
  const ran = await world.run('run', 'home', 'throws', '--out', 'throws');
  assert.equal(ran.code, 1);
  assert.doesNotMatch(ran.err + JSON.stringify(json(world, 'throws').missing), /Call log/);
  assert.match(ran.err, /locator\.click: Timeout/);
});

test('a profile with a scripts folder of its own lists and runs that folder only, and forget says where it stays', async () => {
  const world = await openWorld({ description: village, profiles: ['home', 'apart'] });
  world.computer.config = { profiles: { apart: { scripts: '/made-up/apart' } } };
  world.learn('general', () => {});
  world.learn('mine', () => {}, { folder: '/made-up/apart' });
  assert.match((await world.run('scripts', 'apart')).out, /^scripts in \/made-up\/apart\nmine\n/);
  assert.doesNotMatch((await world.run('scripts', 'home')).out, /mine/);
  assert.equal((await world.run('run', 'apart', 'mine')).code, 0);
  assert.equal((await world.run('run', 'apart', 'general')).code, 2);
  assert.equal((await world.run('run', 'home', 'mine')).code, 2);
  const here = await world.run('scripts');
  assert.match(here.err, /profile: home/);
  assert.match(here.out, /general/);
  world.computer.folder = world.computer.home;
  const nowhere = await world.run('scripts');
  assert.equal(nowhere.code, 0, nowhere.err);
  assert.match(nowhere.out, /^scripts in \/made-up\/scripts\ngeneral\n/);
  assert.equal((await world.run('scripts', 'nobody')).code, 2);
  assert.match((await world.run('forget', 'apart')).out, /Its scripts stay in \/made-up\/apart/);
  assert.match((await world.run('forget', 'apart', '--yes')).out, /Its scripts stay in \/made-up\/apart/);
});
