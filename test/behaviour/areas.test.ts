import assert from 'node:assert/strict';
import test from 'node:test';
import { openWorld } from '../../sim/world.ts';
import { village } from '../../sim/worlds/village.ts';

const at = (path: string) => `${village.origin}${path}`;
const open = (profiles?: string[]) => openWorld({ description: village, ...(profiles ? { profiles } : {}) });

test('without a name a command takes the profile of the area of the folder, and says so', async () => {
  const world = await open(['home', 'tool-library']);
  const looked = await world.run('look', at('/'), '--out', 'here');
  assert.equal(looked.code, 0, looked.err);
  assert.match(looked.err, /profile: home \(the area of this folder\)/);
  assert.equal(JSON.parse(world.files('here')['result.json']!).asked.profile, 'home');
  for (const argv of [['requests', at('/tools')], ['check', at('/'), at('/hours')], ['turns'], ['close']]) {
    const ran = await world.run(...argv);
    assert.equal(ran.code, 0, `${argv[0]}: ${ran.err}`);
    assert.match(ran.err, /profile: home/);
  }
  world.computer.origins.set(world.computer.folder, 'git@git.hollowmere.example:tools/catalogue.git');
  const other = await world.run('look', at('/'));
  assert.match(other.err, /profile: tool-library/);
  assert.doesNotMatch((await world.run('look', 'home', at('/'))).err, /area of this folder/);
});

test('sign-in without a name opens the window of the area', async () => {
  const world = await open();
  const signIn = await world.start('sign-in', at('/sign-in'));
  await world.move({ closeWindow: 'home' });
  assert.equal(await signIn.done, 0, signIn.err);
});

test('one word after run is the script', async () => {
  const world = await open();
  world.learn('quotes', () => {});
  const ran = await world.run('run', 'quotes');
  assert.equal(ran.code, 0, ran.err);
  assert.match(ran.err, /profile: home/);
  const lost = await world.run('run', 'home');
  assert.equal(lost.code, 2);
  assert.match(lost.err, /"home" is no learned script.*run <profile> <script>/);
});

test('no card that fits, two that fit alike, or no profile of the area end with 2 and say what to do', async () => {
  const world = await open(['other']);
  const none = await world.run('look', at('/'));
  assert.equal(none.code, 2);
  assert.match(none.err, /no profile "home".*profiles add home/);
  world.computer.folder = world.computer.home;
  const lost = await world.run('close');
  assert.equal(lost.code, 2);
  assert.match(lost.err, /no card of an area fits this folder; name the profile, one of: other/);
  world.computer.cards.set(`${world.computer.home}/.config/areas/a.json`, JSON.stringify({ area: 1, name: 'A', recognise: { folders: ['~'] } }));
  world.computer.cards.set(`${world.computer.home}/.config/areas/b.json`, JSON.stringify({ area: 1, name: 'B', recognise: { folders: ['~'] } }));
  world.computer.cards.set(`${world.computer.home}/.config/areas/c.json`, '{');
  const two = await world.run('turns');
  assert.equal(two.code, 2);
  assert.match(two.err, /the areas A and B fit this folder alike; name the profile, one of: other/);
  assert.match(two.err, /c\.json cannot be read, so it counts as not there/);
  assert.equal((await world.run('forget')).code, 2);
  assert.equal(world.browsers('other').length, 0);
});
