import assert from 'node:assert/strict';
import test from 'node:test';
import { openWorld, type World } from '../../sim/world.ts';
import { village } from '../../sim/worlds/village.ts';

const at = (path: string) => `${village.origin}${path}`;
const windowed = { saved: { config: { profiles: { home: { window: true } } } } };
const json = (world: World, folder: string) => JSON.parse(world.files(folder)['result.json']!);
const tabs = (world: World) => world.browsers('home').flatMap((one) => one.tabs);

for (const keepsWindowless of [false, true]) {
  test(`a profile with a window reads and signs in ${keepsWindowless ? 'where the browser stays without a tab' : 'where the browser ends with its last tab'}`, async () => {
    const world = await openWorld({ description: village, keepsWindowless, ...windowed });
    for (let n = 0; n < 2; n++) {
      const looked = await world.run('look', 'home', at('/'));
      assert.equal(looked.code, 0, looked.err);
    }
    const signIn = await world.start('sign-in', 'home', at('/sign-in'));
    await world.move({ signIn: 'home' });
    await world.move({ closeWindow: 'home' });
    assert.equal(await signIn.done, 0, signIn.err);
  });
}

test('the next command closes the tabs a killed one left, not those of a person or of a waiting script', async () => {
  const world = await openWorld({ description: village });
  const goOn = Promise.withResolvers<void>();
  world.learn('long', async (tools) => {
    await goOn.promise;
    await (tools as unknown as { step(): Promise<void> }).step();
  });
  await world.hold('answer');
  const killed = await world.start('look', 'home', at('/'));
  await world.reached('answer');
  await world.move({ kill: 0 });
  await world.release('answer');
  assert.equal(tabs(world).length, 1);
  const person = { owner: 0, address: at('/'), signIn: false };
  world.browsers('home')[0]!.tabs.push(person);
  const script = await world.start('run', 'home', 'long');
  assert.deepEqual(tabs(world).map((tab) => tab.owner), [0, script.pid]);
  assert.equal(killed.code, null);
  goOn.resolve();
  assert.equal(await script.done, 0, script.err);
  assert.deepEqual(tabs(world), [person]);
});

test('a killed sign-in leaves its window to the person', async () => {
  const world = await openWorld({ description: village });
  await world.start('sign-in', 'home', at('/sign-in'));
  await world.move({ kill: 0 });
  const looked = await world.run('look', 'home', at('/'));
  assert.equal(looked.code, 0, looked.err);
  assert.equal(tabs(world).length, 1);
});

type Saves = { save(name: string, data: unknown): Promise<string>; step(): Promise<void>; page: { goto(address: string): Promise<void> }; log(line: string): void };

for (const awaited of [false, true]) {
  test(`a save that fails, ${awaited ? 'awaited' : 'which nobody awaits'}, ends the run as a refusal that leaves result.json`, async () => {
    const world = await openWorld({ description: village });
    world.learn('keeps', async (tools) => {
      const { save, page } = tools as unknown as Saves;
      const saved = save('a.json', 1);
      if (awaited) await saved;
      await page.goto(at('/'));
    });
    world.computer.faults.add('write');
    const ran = await world.run('run', 'home', 'keeps', '--out', 'kept');
    assert.equal(ran.code, 1, ran.err);
    assert.match(ran.err, /a\.json.*could not be saved: write broke/);
    assert.match(json(world, 'kept').missing[0], /could not be saved/);
  });
}

test('a save that is awaited gives the path of the file', async () => {
  const world = await openWorld({ description: village });
  world.learn('keeps', async (tools) => {
    const { save, log } = tools as unknown as Saves;
    log(await save('a.json', 1));
  });
  const ran = await world.run('run', 'home', 'keeps', '--out', 'kept');
  assert.match(ran.err, /kept\/a\.json/);
});

for (const command of [['look', 'home', at('/')], ['requests', 'home', at('/')], ['run', 'home', 'any']]) {
  test(`${command[0]} that a defect stops says what broke in result.json, and where that lies`, async () => {
    const world = await openWorld({ description: village });
    world.learn('any', () => null);
    world.computer.faults.add('tab');
    const broken = await world.run(...command, '--out', 'broken');
    assert.equal(broken.code, 1);
    assert.match(broken.err, /written: .*broken/);
    assert.match(json(world, 'broken').missing[0], /tab broke/);
  });
}

test('two holders of one turn break what must always hold', async () => {
  const world = await openWorld({ description: village });
  await world.hold('open');
  const first = await world.start('look', 'home', at('/'));
  await world.reached('open');
  world.computer.holding.add({ profile: 'home', id: -1, pid: first.pid + 1000 });
  assert.throws(() => world.check(), /2 commands hold the turn of home/);
});
