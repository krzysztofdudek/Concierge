import assert from 'node:assert/strict';
import test from 'node:test';
import { isHere } from '../../src/browser/domain/limits.ts';
import { openWorld, type World } from '../../sim/world.ts';
import { village } from '../../sim/worlds/village.ts';

const at = (path: string) => `${village.origin}${path}`;
const open = () => openWorld({ description: village, profiles: ['garden', 'home'] });
const FOR = ['--asked-from-far', 'garden'];
const json = (world: World, folder: string) => JSON.parse(world.files(folder)['result.json']!);
const here = (world: World) => world.computer.reached.filter((one) => /localhost|127\.0\.0\.1|home\.hollowmere/.test(one.address));
type Tools = { page: { goto(address: string): Promise<unknown> }; call(address: string): Promise<unknown>; save(name: string, data: unknown): Promise<unknown> };

async function refusedWith(world: World, argv: string[], why: RegExp) {
  const ran = await world.run(...argv);
  assert.equal(ran.code, 2, `${argv.join(' ')}: ${ran.err}`);
  assert.match(ran.err, why, argv.join(' '));
  // What this computer serves must not come back.
  assert.doesNotMatch(ran.out, /"notes"/);
}

test('with --asked-from-far a command takes only the profiles it names, and only what reads and browses', async () => {
  const world = await open();
  assert.equal((await world.run('look', ...FOR, 'garden', at('/'), '--out', 'sent')).code, 0);
  assert.ok(world.files('sent')['page.txt']);
  await refusedWith(world, ['look', ...FOR, 'home', at('/')], /may not use the profile "home"; it may use: garden/);
  await refusedWith(world, ['look', '--asked-from-far', 'garden,work', at('/')], /name the profile; this computer may use: garden, work/);
  for (const command of [['sign-in', 'garden', at('/')], ['close', 'garden'], ['forget', 'garden', '--yes'], ['profiles'], ['turns', 'garden'], ['status']]) {
    await refusedWith(world, [command[0]!, ...FOR, ...command.slice(1)], /only on the computer with the browser|takes no|wrong/);
  }
  await refusedWith(world, ['look', ...FOR, 'garden', at('/search'), '--click', 'Search', '--reads', '/api/search'], /--reads is not for another computer/);
  await refusedWith(world, ['run', ...FOR, 'garden', 'any', '--reads=/api'], /--reads is not for another computer/);
  await refusedWith(world, ['look', ...FOR, 'garden', at('/'), '--asked-from-far', 'home'], /--asked-from-far is for "serve" alone/);
});

test('with --asked-from-far a script is a plain name in the folder of the profile, and no link leads out of it', async () => {
  const world = await open();
  let ran = 0;
  world.learn('any', () => { ran++; });
  world.learn('away', () => { ran++; }, { outside: true });
  for (const script of ['../any', '/made-up/any', '..', 'any/../any', 'a\\b']) await refusedWith(world, ['run', ...FOR, 'garden', script], /by its name alone/);
  await refusedWith(world, ['run', ...FOR, 'garden', 'away'], /leads out of the folder/);
  assert.equal(ran, 0);
  assert.doesNotMatch((await world.run('scripts', ...FOR, 'garden')).out, /away/);
  assert.match((await world.run('scripts', 'garden')).out, /away/);
  assert.equal((await world.run('run', ...FOR, 'garden', 'any')).code, 0);
  assert.equal((await world.run('run', 'garden', 'away')).code, 0);
});

test('every spelling of this computer is known', () => {
  const own = ['198.51.100.7', 'fe80::1%lo0'];
  for (const host of ['localhost', 'LocalHost.', 'a.localhost', '127.0.0.1', '127.1', '2130706433', '0x7f000001', '0', '[::1]', '::1', '[0:0:0:0:0:0:0:1]', '[::]', '[::ffff:127.0.0.1]', '[::ffff:7f00:1]', '[::127.0.0.1]', '198.51.100.7', '[fe80::1]']) assert.ok(isHere(host, own), host);
  for (const host of ['example.com', 'localhost.example.com', '203.0.113.5', '[2001:db8::1]', '192.0.2.127']) assert.ok(!isHere(host, own), host);
});

test('with --asked-from-far no address of this computer is asked for, on the command line or in what a script is asked with', async () => {
  const world = await open();
  world.learn('any', () => {});
  for (const address of ['http://localhost/notes', 'http://127.0.0.1:8080/', 'http://[::1]/']) {
    await refusedWith(world, ['look', ...FOR, 'garden', address], /is an address of the computer with the browser/);
    await refusedWith(world, ['ask', ...FOR, 'garden', at('/'), address], /is an address of the computer with the browser/);
    await refusedWith(world, ['run', ...FOR, 'garden', 'any', '--from', address], /is an address of the computer with the browser/);
  }
  await refusedWith(world, ['run', ...FOR, 'garden', 'any', '--from=localhost:9'], /is an address of the computer with the browser/);
  await refusedWith(world, ['run', ...FOR, 'garden', 'any', '--from', 'file:///made-up/notes.txt'], /no web address/);
  await refusedWith(world, ['look', ...FOR, 'garden', 'http://home.hollowmere.example/notes'], /is an address of the computer with the browser/);
  await refusedWith(world, ['look', ...FOR, 'garden', 'http://198.51.100.7/notes'], /is an address of the computer with the browser/);
  assert.deepEqual(here(world), []);
  assert.equal((await world.run('look', 'garden', 'http://home.hollowmere.example/notes')).code, 0, 'the person may');
});

test('with --asked-from-far a page that leads to this computer ends the command, by a link, a redirect or a script', async () => {
  const world = await open();
  for (const link of ['By name', 'By number', 'Sent on']) {
    await refusedWith(world, ['look', ...FOR, 'garden', at('/nearby'), '--click', link, '--out', link], /is an address of the computer/);
    assert.match(json(world, link).missing[0], /is an address of the computer/);
  }
  const listed = await world.run('requests', ...FOR, 'garden', at('/to-here'));
  assert.equal(listed.code, 2, listed.err);
  assert.doesNotMatch(listed.out, /"notes"/);
  await refusedWith(world, ['ask', ...FOR, 'garden', at('/'), at('/to-here')], /is an address of the computer/);
  world.learn('led', async (tools) => {
    const { page, save } = tools as unknown as Tools;
    await page.goto(at('/to-here')).catch(() => {});
    await save('a.json', 1);
  });
  world.learn('calls', async (tools) => {
    const { page, call } = tools as unknown as Tools;
    await page.goto(at('/'));
    await call('http://home.hollowmere.example/notes').catch(() => {});
    await call(at('/api/hours'));
  });
  for (const script of ['led', 'calls']) await refusedWith(world, ['run', ...FOR, 'garden', script], /is an address of the computer/);
  assert.equal(world.computer.reached.filter((one) => one.address.includes('/api/hours')).length, 0);
  assert.deepEqual(here(world), []);
});

test('with --asked-from-far what a page only asks or links to on this computer is kept back, and the rest is read', async () => {
  const world = await open();
  const quiet = await world.run('look', ...FOR, 'garden', at('/quiet'));
  assert.equal(quiet.code, 0, quiet.err);
  const files = await world.run('look', ...FOR, 'garden', at('/nearby'), '--files', '--out', 'files');
  assert.equal(files.code, 0, files.err);
  assert.match(json(world, 'files').missing.join(), /copy\.txt: .*not come/);
  assert.deepEqual(here(world), []);
});

test('with --asked-from-far no address of a private network is asked for, by its number or by a name that leads there', async () => {
  const world = await open();
  // The first and the last of each private IPv4 range, and link-local, each written as one number.
  for (const host of ['167772161', '2886729729', '2887778302', '3232235777', '2851995905', '[::ffff:a00:1]', '[fd12::1]', '[fc00::1]', '[fe80::2]']) assert.ok(isHere(host), host);
  // The first and the last of the shared address space, which a private network of computers may use, and their neighbours.
  for (const host of ['1681915904', '1686110207']) assert.ok(isHere(host), host);
  for (const host of ['1681915903', '1686110208', '2887778305', '[2001:db8::1]', '[fec0::1]', 'fd.example']) assert.ok(!isHere(host), host);
  world.computer.names.set('router.hollowmere.example', ['fd12::1']);
  for (const host of ['3232235777', '[fd12::1]', 'router.hollowmere.example']) {
    await refusedWith(world, ['look', ...FOR, 'garden', `http://${host}/`], /or of a private network/);
  }
  assert.equal(world.computer.reached.length, 0);
  assert.equal((await world.run('look', 'garden', 'http://router.hollowmere.example/notes')).code, 0, 'the person may');
});
