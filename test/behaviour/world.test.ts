import assert from 'node:assert/strict';
import test from 'node:test';
import { learn, madeUpDay } from '../../sim/days.ts';
import { openWorld, play, type World } from '../../sim/world.ts';
import { village } from '../../sim/worlds/village.ts';
import config from '../saved-worlds/0.1.0/config.json' with { type: 'json' };
import state from '../saved-worlds/0.1.0/concierge.json' with { type: 'json' };
import ticket from '../saved-worlds/0.1.0/ticket.json' with { type: 'json' };

const at = (path: string) => `${village.origin}${path}`;
const open = () => openWorld({ description: village });

test('two commands at once start one browser and take turns, with the start held', async () => {
  const world = await open();
  await world.hold('start');
  const first = await world.start('look', 'home', at('/'));
  await world.reached('start');
  const second = await world.start('look', 'home', at('/'));
  await second.says(/waits for the browser: look \(process \d+\)/);
  await world.release('start');
  assert.deepEqual([await first.done, await second.done], [0, 0]);
  assert.equal(world.computer.browsers.length, 1);
  assert.equal(world.tabs(), 0);
});

for (const operation of ['join', 'hold', 'spawn', 'start', 'tab', 'open', 'answer', 'folder', 'write']) {
  test(`killed at "${operation}", a command holds up nobody and the next one does the same`, async () => {
    const world = await open();
    await world.hold(operation);
    await world.start('look', 'home', at('/'));
    await world.reached(operation);
    await world.move({ kill: 0 });
    await world.release(operation);
    const next = await world.run('look', 'home', at('/'));
    assert.equal(next.code, 0, next.err);
    assert.match(next.out, /Welcome/);
    assert.equal(world.browsers('home').length, 1);
  });
}

test('killed while it ends the browser, the next close ends it', async () => {
  const world = await open();
  await world.run('look', 'home', at('/'));
  await world.hold('end');
  await world.start('close', 'home');
  await world.reached('end');
  await world.move({ kill: 1 });
  await world.release('end');
  assert.match((await world.run('close', 'home')).out, /is closed/);
  assert.equal(world.browsers('home').length, 0);
});

test('a start that was cut is found and ended by close', async () => {
  const world = await open();
  await world.hold('start');
  await world.start('look', 'home', at('/'));
  await world.reached('start');
  await world.move({ kill: 0 });
  assert.match((await world.run('close', 'home')).out, /is closed/);
  assert.equal(world.browsers('home').length, 0);
});

test('a journal played in a fresh world comes to the same', async () => {
  const first = await open();
  await madeUpDay(first, village.origin, 7);
  const again = await open();
  learn(again, village.origin);
  await play(again, first.journal);
  const told = (world: World) => world.commands.map(({ argv, code, out }) => [argv, code, out.replace(/process \d+/g, 'process')]);
  assert.deepEqual(told(again), told(first));
});

test('in a hundred made-up days what must always hold holds', async () => {
  for (let seed = 1; seed <= 100; seed++) {
    const world = await open();
    await madeUpDay(world, village.origin, seed).catch((broken: Error) => {
      throw new Error(`${broken.message}\nseed ${seed}, played: ${JSON.stringify(world.journal)}`);
    });
  }
});

test('what version 0.1.0 wrote down opens: the configuration, a browser that is gone and a ticket of a dead process', async () => {
  const world = await openWorld({ description: village, saved: { config, profile: { name: 'home', state }, ticket } });
  assert.match((await world.run('profiles')).out, /home {2}\(always with its window\)/);
  const looked = await world.run('look', 'home', at('/'));
  assert.equal(looked.code, 0, looked.err);
  assert.equal(world.computer.browsers.at(-1)?.window, true);
});

test('a command with --asked-from-far that reached this computer or left its profile breaks what must always hold', async () => {
  const world = await openWorld({ description: village });
  const sent = await world.run('look', '--asked-from-far', 'home', 'home', at('/'), '--out', 'far');
  world.computer.reached.push({ method: 'GET', address: 'http://localhost/notes', command: sent.pid });
  assert.throws(() => world.check(), /reached this one/);
  world.computer.reached.pop();
  world.computer.opened.push({ pid: sent.pid, profile: 'work' });
  assert.throws(() => world.check(), /touched the profile work/);
  world.computer.opened.pop();
  world.computer.folders.push({ pid: sent.pid, path: '/made-up/elsewhere' });
  assert.throws(() => world.check(), /wrote outside its folder/);
});
