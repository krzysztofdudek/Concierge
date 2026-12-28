import assert from 'node:assert/strict';
import test from 'node:test';
import { openWorld, type Saved } from '../../sim/world.ts';
import { village } from '../../sim/worlds/village.ts';
import { withoutProfile } from '../../src/shared/domain/config.ts';
import { VERSION } from '../../src/shared/domain/version.ts';
import config from '../saved-worlds/0.1.0/config.json' with { type: 'json' };
import state from '../saved-worlds/0.1.0/concierge.json' with { type: 'json' };

const at = (path: string) => `${village.origin}${path}`;
const open = (profiles = ['home', 'work']) => openWorld({ description: village, profiles });
const says = `concierge ${VERSION}`;

test('status waits for a profile, then for a sign-in, then works and says whose browser runs', async () => {
  const world = await open([]);
  world.computer.fetched = true;
  const none = await world.run('status');
  assert.deepEqual([none.code, none.out], [3, `${says} waits for you: there is no profile yet. "concierge profiles add <name>", then "concierge sign-in <name> <address>"\n`]);
  await world.run('profiles', 'add', 'home');
  await world.run('profiles', 'add', 'work');
  const nobody = await world.run('status');
  assert.deepEqual([nobody.code, nobody.out], [3, `${says} waits for you: nobody has signed in yet. "concierge sign-in home <address>"\n`]);
  const signing = await world.start('sign-in', 'home', at('/sign-in'));
  assert.equal((await world.run('status')).code, 3);
  await world.move({ closeWindow: 'home' });
  assert.equal(await signing.done, 0);
  await world.run('look', 'home', at('/'));
  const works = await world.run('status');
  assert.deepEqual([works.code, works.out, works.err], [0, `${says} works: 2 profiles: home (signed in once, its browser runs); work (nobody signed in yet)\n`, '']);
});

test('status says what is broken and what mends it, and that Chromium is still to be fetched is not', async () => {
  const world = await open(['home']);
  assert.match((await world.run('status')).out, /sign-in home <address>"\. Chromium is not here yet: the first command fetches it\n$/);
  await world.run('look', 'home', at('/'));
  world.browsers('home')[0]!.silent = true;
  const silent = await world.run('status');
  assert.equal(silent.code, 1);
  assert.match(silent.out, /is broken: the browser of "home" \(process \d+\) does not answer; "concierge close home" ends it/);
  world.computer.trouble = '/made-up/config.json is not valid JSON: mend it or take it away';
  const unreadable = await world.run('status');
  assert.deepEqual([unreadable.code, unreadable.out], [1, `${says} is broken: ${world.computer.trouble}\n`]);
});

test('a profile of 0.1.0 counts as signed in', async () => {
  const world = await openWorld({ description: village, saved: { config, profile: { name: 'home', state } } as Saved });
  assert.equal((await world.run('status')).code, 0);
});

test('forget without --yes says what goes, ends with 1 and deletes nothing', async () => {
  const world = await open();
  const asked = await world.run('forget', 'home');
  assert.deepEqual([asked.code, asked.err], [1, '']);
  assert.equal(asked.out, 'this deletes the profile "home" with all its sign-ins. They cannot come back: you would sign in again.\nLearned scripts and results stay. To do it: concierge forget home --yes\n');
  assert.deepEqual([...world.computer.profiles.keys()], ['home', 'work']);
  const unknown = await world.run('forget', 'hmoe', '--yes');
  assert.equal(unknown.code, 2);
  assert.match(unknown.err, /there is no profile "hmoe"/);
});

test('forget --yes ends the browser and takes the profile, its queue and its line, and no other', async () => {
  const world = await open();
  await world.run('look', 'home', at('/'));
  await world.run('look', 'work', at('/'));
  world.computer.config = { scripts: '/made-up/mine', profiles: { home: { window: false }, work: { window: true } } };
  const forgot = await world.run('forget', 'home', '--yes');
  assert.equal(forgot.code, 0, forgot.err);
  assert.deepEqual([...world.computer.profiles.keys()], ['work']);
  assert.deepEqual(world.computer.config, { scripts: '/made-up/mine', profiles: { work: { window: true } } });
  assert.deepEqual([world.browsers('home').length, world.browsers('work').length, world.computer.queues.has('home'), world.computer.aside.length], [0, 1, false, 0]);
});

test('forget waits for a script with tabs open', async () => {
  const world = await open();
  const between = Promise.withResolvers<void>();
  world.learn('steps', async (given) => {
    const { step } = given as { step(): Promise<void> };
    await between.promise;
    await step();
  });
  const script = await world.start('run', 'home', 'steps');
  const forgetting = await world.start('forget', 'home', '--yes');
  assert.equal(world.computer.profiles.has('home'), true);
  between.resolve();
  assert.equal(await script.done, 0, script.err);
  assert.equal(await forgetting.done, 0, forgetting.err);
  world.check();
  assert.deepEqual([world.computer.profiles.has('home'), world.browsers('home').length], [false, 0]);
});

test('a command that waited behind a forget finds no profile and starts no browser', async () => {
  for (const operation of ['set aside', 'erase']) {
    const world = await open();
    await world.hold(operation);
    const forgetting = await world.start('forget', 'home', '--yes');
    await world.reached(operation);
    const behind = await world.start('look', 'home', at('/'));
    await world.release(operation);
    assert.equal(await forgetting.done, 0, forgetting.err);
    assert.equal(await behind.done, 2);
    assert.match(behind.err, /profile "home"/);
    assert.equal(world.computer.browsers.length, 0);
  }
});

test('a forget that waits too long ends with 75 and deletes nothing', async () => {
  const world = await open();
  await world.hold('answer');
  await world.start('look', 'home', at('/'));
  const forgetting = await world.run('forget', 'home', '--yes', '--wait', '0');
  assert.equal(forgetting.code, 75);
  assert.equal(world.computer.profiles.has('home'), true);
});

for (const operation of ['end', 'set aside', 'drop settings', 'drop queue', 'erase']) {
  test(`killed at "${operation}", a forget leaves no profile that half works, and the next one finishes it`, async () => {
    const world = await open();
    world.computer.config = { profiles: { home: { window: false } } };
    await world.run('look', 'home', at('/'));
    await world.hold(operation);
    await world.start('forget', 'home', '--yes');
    await world.reached(operation);
    await world.move({ kill: 1 });
    await world.release(operation);
    const whole = operation === 'end' || operation === 'set aside';
    assert.equal(world.computer.profiles.has('home'), whole);
    const next = await world.run('forget', 'home', '--yes');
    assert.equal(next.code, 0, next.err);
    assert.deepEqual([world.computer.profiles.size, world.computer.aside.length, world.computer.queues.has('home'), world.computer.config], [1, 0, false, { profiles: {} }]);
  });
}

test('a profile that was a link says where what it pointed to stays', async () => {
  const world = await open();
  world.computer.profiles.get('home')!.link = '/made-up/elsewhere';
  const forgot = await world.run('forget', 'home', '--yes');
  assert.match(forgot.err, /"home" was a link: .* \/made-up\/elsewhere stays/);
});

test('the line of a profile leaves the configuration and every other character stays', () => {
  const text = '{\n\t"scripts": "a } \\" b",\n  "profiles": {\n    "home": { "window": true },\n    "work": {}\n  },\n "n": 1.50\n}\n';
  assert.equal(withoutProfile(text, 'home'), text.replace('"home": { "window": true },\n    ', ''));
  assert.equal(withoutProfile(text, 'work'), text.replace(',\n    "work": {}', ''));
  assert.equal(withoutProfile('{"profiles":{ "home": {} },"x":[{"home":1}]}', 'home'), '{"profiles":{},"x":[{"home":1}]}');
  assert.equal(withoutProfile('{"profiles": {"home": 1, "home": 2, "b": 3}}', 'home'), '{"profiles": {"b": 3}}');
  assert.equal(withoutProfile(text, 'gone'), text);
  assert.equal(withoutProfile('{"scripts": "s"}', 'home'), '{"scripts": "s"}');
});

test('status does not leave unseen the sign-ins that a cut forget left on the computer', async () => {
  const world = await open();
  await world.hold('erase');
  await world.start('forget', 'home', '--yes');
  await world.reached('erase');
  await world.move({ kill: 0 });
  await world.release('erase');
  const half = `${says} is broken: the profile "home" is only half deleted, and its sign-ins are still on this computer. "concierge forget home --yes" finishes it`;
  const cut = await world.run('status');
  assert.deepEqual([cut.code, cut.out], [1, `${half}\n`]);
  await world.run('forget', 'home', '--yes');
  assert.equal((await world.run('status')).code, 3);
});

test('profiles add finishes a cut forget before it makes the profile anew, and makes none when it cannot', async () => {
  const world = await open();
  world.computer.config = { profiles: { home: { window: true } } };
  await world.hold('drop settings');
  await world.start('forget', 'home', '--yes');
  await world.reached('drop settings');
  await world.move({ kill: 0 });
  await world.release('drop settings');
  world.computer.stuck = '/made-up/profiles/.forgotten-home.1 cannot be erased';
  const refused = await world.run('profiles', 'add', 'home');
  assert.equal(refused.code, 1);
  assert.match(refused.err, /\.forgotten-home\.1 cannot be erased/);
  assert.deepEqual([world.computer.profiles.has('home'), world.computer.aside.length], [false, 1]);
  world.computer.stuck = null;
  const made = await world.run('profiles', 'add', 'home');
  assert.equal(made.code, 0, made.err);
  assert.deepEqual([world.computer.profiles.has('home'), world.computer.aside.length, world.computer.config], [true, 0, { profiles: {} }]);
  assert.equal((await world.run('status')).code, 3);
});

test('status names the profiles in which nobody signed in, also when others work', async () => {
  const world = await openWorld({ description: village, profiles: ['home', 'work'] });
  delete world.computer.profiles.get('home')!.unsigned;
  world.computer.fetched = true;
  const status = await world.run('status');
  assert.equal(status.code, 0, status.out);
  assert.match(status.out, /works: 2 profiles: home \(signed in once\); work \(nobody signed in yet\)\n$/);
  await world.run('look', 'work', `${village.origin}/`);
  assert.match((await world.run('status')).out, /; work \(nobody signed in yet, its browser runs\)/);
});

test('status says that the last start of Chromium lacked something, until a start succeeds', async () => {
  const world = await openWorld({ description: village });
  world.computer.cannotStart = 'Chromium lacks system libraries: run "the made-up command"';
  assert.equal((await world.run('look', 'home', `${village.origin}/`)).code, 1);
  const browsers = world.computer.browsers.length;
  const status = await world.run('status');
  assert.equal(status.code, 1, status.out);
  assert.match(status.out, /is broken: Chromium lacks system libraries: run "the made-up command"\n$/);
  assert.equal(world.computer.browsers.length, browsers, 'status starts nothing');
  world.computer.cannotStart = null;
  await world.run('look', 'home', `${village.origin}/`);
  assert.doesNotMatch((await world.run('status')).out, /broken/);
});

test('close --all ends the browsers of all profiles, and a busy one ends it with 75 after the others', async () => {
  const world = await openWorld({ description: village, profiles: ['garden', 'home', 'work'] });
  for (const name of ['garden', 'home', 'work']) await world.run('look', name, `${village.origin}/`);
  await world.hold('open');
  const looking = await world.start('look', 'garden', `${village.origin}/`);
  await world.reached('open');
  const closed = await world.run('close', '--all', '--wait', '0');
  assert.equal(closed.code, 75, closed.err);
  assert.match(closed.err, /busy.*look/);
  assert.match(closed.out, /^the browser of "home" is closed\nthe browser of "work" is closed\n$/);
  assert.equal(world.browsers('garden').length, 1);
  await world.release('open');
  assert.equal(await looking.done, 0, looking.err);
  const rest = await world.run('close', '--all');
  assert.equal(rest.code, 0, rest.err);
  assert.match(rest.out, /"garden" is closed\nno browser of "home" runs\nno browser of "work" runs/);
  assert.equal((await world.run('close', 'home', '--all')).code, 2);
});
