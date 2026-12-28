import assert from 'node:assert/strict';
import test from 'node:test';
import { openWorld, type World } from '../../sim/world.ts';
import { village } from '../../sim/worlds/village.ts';

const at = (path: string) => `${village.origin}${path}`;
const open = () => openWorld({ description: village });
const json = (world: World, folder: string) => JSON.parse(world.files(folder)['result.json']!);

type Tools = {
  page: { goto(address: string): Promise<unknown> };
  call(address: string, options?: { pause?: number }): Promise<{ status: number; json(): { came: string } }>;
  args: Record<string, unknown>;
};
const learn = (world: World, name: string, run: (tools: Tools) => unknown) => world.learn(name, async (given) => {
  const tools = given as unknown as Tools;
  await tools.page.goto(at('/tools'));
  return run(tools);
});
const calls = (world: World, name: string, paths: string[], pause?: number) => learn(world, name, async ({ call }) => {
  for (const path of paths) await call(path, pause === undefined ? {} : { pause });
});
const gaps = (world: World) => world.computer.questions.slice(1).map((one, i) => one.at - world.computer.questions[i]!.answered!);

for (const [pause, gap] of [[undefined, 500], [2000, 2000], [1, 300]] as const) {
  test(`between an answer and the next question to a site lie ${gap} ms when a script asks for ${pause ?? 'nothing'}`, async () => {
    const world = await open();
    calls(world, 'two', ['/api/hours', '/api/hours'], pause);
    assert.equal((await world.run('run', 'home', 'two')).code, 0);
    assert.deepEqual(gaps(world), [gap]);
  });
}

test('calls started at once go one after the other, and another site does not wait', async () => {
  const world = await open();
  learn(world, 'once', ({ call }) => Promise.all([call('/api/hours'), call('/api/hours'), call(`${village.elsewhere}/x`)]));
  const ran = await world.run('run', 'home', 'once', '--out', 'once');
  assert.equal(ran.code, 0, ran.err);
  const began = world.computer.questions[0]!.at;
  assert.deepEqual(world.computer.questions.map((one) => [one.site, one.at - began]), [[village.origin, 0], [village.elsewhere, 0], [village.origin, 500]]);
  assert.deepEqual(json(world, 'once').requests, { sent: 3, sites: { [village.origin]: 2, [village.elsewhere]: 1 }, waited: 0 });
});

for (const [path, came, waits] of [['/api/twice', 'twice', [2000, 2000]], ['/api/dated', 'dated', [90_000]], ['/api/unwell', 'unwell', [30_000]]] as const) {
  test(`${path} is asked again when the site said, and the command says that it waits`, async () => {
    const world = await open();
    learn(world, 'wait', async ({ call }) => ({ came: (await call(path)).json().came }));
    const ran = await world.run('run', 'home', 'wait', '--out', 'wait');
    assert.equal(ran.code, 0, ran.err);
    assert.match(ran.err, /says to wait \((429|503)\): asking again in \d+ s/);
    assert.deepEqual(gaps(world), waits);
    assert.equal(json(world, 'wait').returned.came, came);
    assert.equal(json(world, 'wait').requests.waited, waits.length);
  });
}

test('a site that asks for an hour ends the run at once and says for how long', async () => {
  const world = await open();
  calls(world, 'hour', ['/api/in-an-hour']);
  const ran = await world.run('run', 'home', 'hour', '--out', 'hour');
  assert.equal(ran.code, 4, ran.err);
  assert.match(ran.err, /wait 60 minutes/);
  assert.doesNotMatch(ran.err, /window/);
  assert.equal(world.computer.questions.length, 1);
  assert.match(json(world, 'hour').missing[0], /60 minutes/);
});

test('after the third time again the page has refused', async () => {
  const world = await open();
  calls(world, 'busy', ['/api/busy']);
  const ran = await world.run('run', 'home', 'busy');
  assert.equal(ran.code, 4, ran.err);
  assert.match(ran.err, /refused \(429 4 times\)/);
  assert.deepEqual(gaps(world), [30_000, 30_000, 30_000]);
});

test('the request after the most ends the run, and what was saved stays', async () => {
  const world = await open();
  learn(world, 'many', async (given) => {
    const { call, save } = given as Tools & { save(name: string, data: unknown): Promise<unknown> };
    await call('/api/hours');
    await save('first.json', 1);
    await call('/api/hours');
    await call('/api/hours');
  });
  const ran = await world.run('run', 'home', 'many', '--most', '2', '--out', 'many');
  assert.equal(ran.code, 1, ran.err);
  assert.equal(world.computer.questions.length, 2);
  assert.match(json(world, 'many').missing[0], /2 requests/);
  assert.equal(world.files('many')['first.json'], '1\n');
  assert.equal(json(world, 'many').asked.args.most, undefined);
  assert.equal((await world.run('run', 'home', 'many', '--most', 'all')).code, 2);
});

test('while it waits for a site a command keeps its turn, and Ctrl-C ends it at once', async () => {
  const world = await open();
  calls(world, 'twice', ['/api/twice']);
  const first = await world.start('run', 'home', 'twice');
  await first.says(/says to wait/);
  const second = await world.start('look', 'home', at('/'));
  await second.says(/waits for the browser: run twice/);
  await world.move({ stop: 0 });
  assert.equal(first.code, 130);
  assert.equal(await second.done, 0, second.err);
  assert.equal(world.computer.questions.length, 1);
});

test('a 429 to the page\'s own request ends the run, also where a script has called the address before', async () => {
  const world = await open();
  learn(world, 'after', async (given) => {
    const { call, page, step } = given as Tools & { step(): Promise<void> };
    await call('/api/once');
    await page.goto(at('/again'));
    await step();
  });
  const ran = await world.run('run', 'home', 'after');
  assert.equal(ran.code, 4, ran.err);
  assert.match(ran.err, /429 to its own request/);
});

test('the files of a page are asked at the same pace', async () => {
  const world = await open();
  world.computer.profiles.get('home')!.cookies.set(village.origin, `${village.site.cookie.name}=${village.site.cookie.value}`);
  assert.equal((await world.run('look', 'home', at('/files'), '--files')).code, 0);
  assert.deepEqual(gaps(world), [500, 500, 500, 500]);
});
