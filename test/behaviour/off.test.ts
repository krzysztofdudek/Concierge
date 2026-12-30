// A computer that is switched off is left alone: what must hold is that nobody ever connects to it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { startsOnConnect } from '../../src/shared/domain/presence.ts';
import { madeUpDayOfTwo, openTwo, type Two } from '../../sim/two.ts';
import { village } from '../../sim/worlds/village.ts';
import { openWorld } from '../../sim/world.ts';

const HALF = 30_000;
const asked = (two: Two) => two.net.asked.length;
const log = (command: { out: string; err: string }) => command.out + command.err;
const times = (text: string, line: RegExp) => text.split('\n').filter((one) => line.test(one)).length;

/** Second by second, as a computer that is awake: a longer step is a sleep to `serve`. */
async function pass(two: Two, ms: number) {
  for (let left = ms; left > 0; left -= 1000) await two.later(Math.min(1000, left));
}

/** A `serve` whose attic has a `there`, connected. */
async function connected(options = {}) {
  const two = await openTwo(village, { there: true, ...options });
  return { two, serving: await two.serve() };
}

test('a computer that is off at the start of serve is asked for every half minute, and connected once it is there', async () => {
  const two = await openTwo(village, { there: true });
  await two.move({ power: 'off' });
  const serving = await two.laptop.start('serve');
  for (let i = 0; i < 5; i++) await pass(two, HALF);
  assert.equal(asked(two), 6);
  assert.equal(times(log(serving), /attic is off/), 1, log(serving));
  const status = await two.laptop.run('status');
  // As without the computer that is off: here nobody has signed in yet.
  assert.equal(status.code, 3, status.err);
  assert.match(status.out, /"concierge serve" runs: attic is off/);
  await two.move({ power: 'on' });
  await pass(two, HALF);
  assert.doesNotMatch(log(serving), /connected to attic/);
  await pass(two, HALF);
  assert.match(log(serving), /connected to attic/);
});

test('before the first connection it says there twice too: a serve started while it goes down leaves it alone', async () => {
  const two = await openTwo(village, { there: true });
  await two.move({ power: 'going' });
  const serving = await two.laptop.start('serve');
  for (let i = 0; i < 3; i++) await pass(two, HALF);
  assert.match(log(serving), /attic is off/);
  assert.doesNotMatch(log(serving), /connected to attic/);
  assert.deepEqual(two.net.woken, []);
});

test('a computer that serve first sees in the settings has to say there twice, half a minute apart', async () => {
  const two = await openTwo(village, { there: true });
  const config = two.laptop.computer.config as object;
  two.laptop.computer.config = { ...config, computers: {} };
  const serving = await two.laptop.start('serve');
  await pass(two, HALF);
  two.laptop.computer.config = config;
  await pass(two, HALF - 1000);
  assert.equal(asked(two), 1);
  assert.doesNotMatch(log(serving), /connected to attic/);
  await pass(two, 2000);
  assert.equal(asked(two), 2);
  assert.match(log(serving), /connected to attic/);
});

test('a desk that another serve took over is left to it for ten minutes, also with a "there"', async () => {
  const { two, serving } = await connected();
  const desktop = await openWorld({ description: village, net: two.net, profiles: ['garden'] });
  desktop.computer.called = 'desktop';
  desktop.computer.config = two.laptop.computer.config;
  const second = await desktop.start('serve');
  const both = async (ms: number) => { for (let left = ms; left > 0; left -= 1000) { await two.later(1000); await desktop.move({ later: 1000 }); } };
  await both(HALF * 4);
  assert.match(log(second), /connected to attic/);
  assert.equal(times(log(serving), /took over/), 1, log(serving));
  assert.doesNotMatch(log(second), /took over/);
  const before = two.attic.commands.filter((one) => one.argv[0] === 'listen').length;
  await both(8 * 60_000);
  assert.equal(two.attic.commands.filter((one) => one.argv[0] === 'listen').length, before);
  await both(3 * 60_000);
  assert.equal(two.attic.commands.filter((one) => one.argv[0] === 'listen').length, before + 1);
});

test('after a line has ended half a minute passes before the first question, and it has to say there once more', async () => {
  const { two, serving } = await connected();
  await two.move({ power: 'going' });
  const before = asked(two);
  await pass(two, HALF - 1);
  assert.equal(asked(two), before);
  await pass(two, 1);
  await pass(two, HALF);
  assert.match(log(serving), /attic is off/);
  await two.move({ power: 'on' });
  await pass(two, HALF);
  await pass(two, HALF);
  assert.equal(times(log(serving), /connected to attic/), 2, log(serving));
  assert.deepEqual(two.net.woken, []);
});

test('a line that breaks while the computer runs comes back after two answers, half a minute apart', async () => {
  const { two, serving } = await connected();
  await two.move({ line: 'cut' });
  await pass(two, HALF);
  assert.equal(times(log(serving), /connected to attic/), 1);
  await pass(two, HALF);
  assert.equal(times(log(serving), /connected to attic/), 2, log(serving));
});

test('a computer goes off with its command, a schedule that needs it and a write under way: its command is stopped, the rest goes on', async () => {
  const { two, serving } = await connected();
  two.laptop.computer.scripts.set('held', { about: null, run: () => {}, writer: { plan: () => new Promise(() => {}), change: () => null } });
  two.laptop.learn('slow', async () => { await new Promise(() => {}); });
  two.laptop.computer.config = { ...two.laptop.computer.config as object, schedules: { slow: { profile: 'garden', script: 'slow', every: '1h', needs: 'attic' } } };
  await pass(two, 60_000);
  await two.attic.start('run', 'garden', 'slow');
  const running = () => two.laptop.commands.filter((one) => one.argv[0] === 'run' && one.code === null).length;
  assert.equal(running(), 2);
  const writing = await two.laptop.start('write', 'garden', 'held');
  await two.move({ power: 'off' });
  await pass(two, 1000);
  assert.equal(running(), 1);
  for (let i = 0; i < 10; i++) await pass(two, HALF);
  assert.match(log(serving), /attic is off/);
  assert.equal(writing.code, null, writing.err);
  assert.deepEqual(two.net.woken, []);
});

test('a computer that falls silent, a laptop that slept, and a changed config.json wait and ask before ssh starts', async () => {
  const { two, serving } = await connected();
  await two.move({ lid: 'shut' });
  await two.later(3_600_000);
  await two.move({ power: 'off' });
  await two.move({ lid: 'open' });
  for (let i = 0; i < 4; i++) await pass(two, HALF);
  const config = two.laptop.computer.config as { computers: { attic: object } };
  // The `there` goes: the way is looked at, and an ordinary one is connected as before.
  two.laptop.computer.config = { ...config, computers: { attic: { ssh: 'attic', profiles: ['garden'] } } };
  await two.move({ power: 'on' });
  await pass(two, 1000);
  assert.ok(two.net.asked.includes('ssh -G attic'));
  assert.equal(times(log(serving), /connected to attic/), 2, log(serving));
  // And it comes: the line that stands ends, and half a minute passes.
  two.laptop.computer.config = config;
  await pass(two, 1000);
  const before = asked(two);
  await pass(two, HALF - 2000);
  assert.equal(asked(two), before);
  await pass(two, 2000);
  await pass(two, HALF);
  assert.equal(times(log(serving), /connected to attic/), 3, log(serving));
});

test('a computer that somebody would wake is never connected without a "there", and status and the log say so', async () => {
  const two = await openTwo(village, { starts: true });
  await two.move({ power: 'off' });
  const serving = await two.laptop.start('serve');
  for (let i = 0; i < 4; i++) await pass(two, HALF);
  assert.equal(times(log(serving), /put "there" into its entry/), 1, log(serving));
  const status = await two.laptop.run('status');
  assert.equal(status.code, 1);
  assert.match(status.out + status.err, /the way to attic starts it when somebody connects/);
  await two.move({ power: 'on' });
  await pass(two, HALF);
  assert.doesNotMatch(log(serving), /connected to attic/);
  assert.deepEqual(two.net.woken, []);
});

test('a "there" that does not come back or does not start counts as not there, and a miswritten one connects nothing', async () => {
  const two = await openTwo(village, { there: true });
  two.net.hosts.get('attic')!.hangs = true;
  const serving = await two.laptop.start('serve');
  await pass(two, 10_000);
  assert.match(log(serving), /attic is off/);
  const entry = { ssh: 'attic', profiles: ['garden'] };
  two.laptop.computer.config = { computers: { attic: { ...entry, there: ['no-such-program'] } } };
  await pass(two, 1000);
  assert.match(log(serving), /the "there" of attic cannot be asked: spawn no-such-program ENOENT/);
  for (const wrong of [{ there: 'runs attic' }, { There: ['runs', 'attic'] }]) {
    two.laptop.computer.config = { computers: { attic: { ...entry, ...wrong } } };
    await pass(two, HALF);
    const status = await two.laptop.run('status');
    assert.equal(status.code, 1);
    assert.match(status.out, /the computer "attic" is not connected/);
  }
  assert.doesNotMatch(log(serving), /connected to attic/);
});

test('an entry with an unknown key and no "there" that can be read is not connected, and status and the log name the key', async () => {
  const entry = { ssh: 'attic', profiles: ['garden'] };
  for (const [wrong, key] of [[{ theer: ['runs', 'attic'] }, 'theer'], [{ 'there ': ['runs', 'attic'] }, 'there '], [{ May: {} }, 'May']] as [object, string][]) {
    const two = await openTwo(village);
    two.laptop.computer.config = { computers: { attic: { ...entry, ...wrong } } };
    const serving = await two.laptop.start('serve');
    await pass(two, HALF * 2);
    const named = new RegExp(`the computer "attic" is not connected: "${key}" is `);
    assert.match(log(serving), named);
    const status = await two.laptop.run('status');
    assert.equal(status.code, 1);
    assert.match(status.out, named);
    assert.doesNotMatch(log(serving), /connected to attic/);
    assert.equal(asked(two), 0);
  }
  // With a "there" that can be read it is connected, and may ask nothing.
  const two = await openTwo(village, { there: true });
  const config = two.laptop.computer.config as { computers: { attic: object } };
  two.laptop.computer.config = { ...config, computers: { attic: { ...config.computers.attic, theer: 1 } } };
  const serving = await two.serve();
  assert.match(serving.err, /may ask nothing, its entry is broken: "theer" is not one of its keys/);
});

test('a way is one that starts its computer only when OrbStack stands in ProxyCommand', () => {
  for (const way of ['\'/made-up/OrbStack.app/Contents/MacOS/OrbStack Helper\' ssh-proxy-fdpass 501', '/made-up/.orbstack/bin/proxy', 'orb ssh-proxy', '/usr/local/bin/orbctl proxy']) {
    assert.ok(startsOnConnect(`hostname made-up\nproxycommand ${way}\n`), way);
  }
  for (const way of ['ssh -W %h:%p orbstack', 'ssh -W %h:%p jump', 'nc made-up 22']) assert.ok(!startsOnConnect(`proxycommand ${way}\n`), way);
  assert.ok(!startsOnConnect('hostname orb\nuser orb\n'));
});

test('a schedule that needs a computer which is off is left out without a fault, and runs once when it is there', async () => {
  const two = await openTwo(village, { there: true });
  let runs = 0;
  let fails = true;
  two.laptop.learn('fetch', async () => { runs++; if (fails) throw new Error('made up'); });
  two.laptop.computer.config = { ...two.laptop.computer.config as object, alarm: ['tell'], schedules: { fetch: { profile: 'garden', script: 'fetch', every: '5m', needs: 'attic' } } };
  const serving = await two.laptop.start('serve');
  await two.later(1000);
  assert.equal(runs, 1);
  await two.move({ power: 'off' });
  for (let i = 0; i < 40; i++) await two.later(60_000);
  assert.equal(runs, 1);
  assert.equal(two.laptop.computer.told.length, 1);
  assert.match((await two.laptop.run('schedules')).out, /waits: attic is off/);
  // The fault from before stays open: nothing that was left out ends it.
  assert.match((await two.laptop.run('status')).out, /the schedule "fetch" has an open fault/);
  assert.equal(times(log(serving), /the schedule "fetch" waits: attic is off/), 1, log(serving));
  fails = false;
  await two.move({ power: 'on' });
  await two.later(HALF);
  assert.equal(runs, 2);
  await two.later(60_000);
  assert.equal(runs, 2);
  assert.doesNotMatch((await two.laptop.run('status')).out, /open fault/);
});

test('a "needs" that names no computer with a "there" is a fault of the settings, and that schedule does not run', async () => {
  const world = await openWorld({ description: village, profiles: ['home'] });
  const schedule = (needs: unknown) => ({ profile: 'home', script: 'none', every: '5m', needs });
  world.computer.config = { computers: { attic: { ssh: 'attic', profiles: ['home'] } }, schedules: { a: schedule('attic'), b: schedule('cellar'), c: schedule(1) } };
  const list = await world.run('schedules');
  for (const name of ['a', 'b', 'c']) assert.match(list.out + list.err, new RegExp(`the schedule "${name}" has a "needs"`));
});

test('made-up days with a computer that is switched off and on: nobody ever connects to it while it is off', async () => {
  for (let seed = 1; seed <= 60; seed++) {
    const two = await openTwo(village, { there: true });
    try {
      await madeUpDayOfTwo(two, village.origin, seed, 40, { switched: true });
    } catch (e) {
      throw new Error(`seed ${seed}: ${(e as Error).message}`);
    }
  }
});
