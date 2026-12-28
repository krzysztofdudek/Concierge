import assert from 'node:assert/strict';
import test from 'node:test';
import { sameSite } from '../../src/browser/domain/site.ts';
import { openWorld, type World } from '../../sim/world.ts';
import { village } from '../../sim/worlds/village.ts';

const at = (path: string) => `${village.origin}${path}`;
const open = () => openWorld({ description: village });
const reached = (world: World, part: string) => world.computer.reached.filter((one) => one.address.includes(part)).length;

test('ask asks one address once with the headers the page sent, and prints and saves the answer without its secrets', async () => {
  const world = await open();
  const asked = await world.run('ask', 'home', at('/tools'), at('/api/tools?page=1'), '--like', '/api/tools', '--out', 'asked');
  assert.equal(asked.code, 0, asked.err);
  assert.match(asked.out, /^200 application\/json .*\/api\/tools\?page=1\n\{"tools":\["ladder"\],"more":false,"token":"REDACTED"\}/);
  assert.match(world.files('asked')['answer.json']!, /"REDACTED"/);
  assert.deepEqual(JSON.parse(world.files('asked')['result.json']!).got, ['asked/answer.json']);
  // Twice by the page, once by the command.
  assert.equal(reached(world, '/api/tools'), 3);
  assert.equal(world.tabs(), 0);
});

test('ask without --like sends no header of the page, and an answer that is no success is an answer', async () => {
  const world = await open();
  const asked = await world.run('ask', 'home', at('/tools'), at('/api/tools?page=1'));
  assert.equal(asked.code, 0, asked.err);
  assert.match(asked.out, /^400 text\/plain /);
});

test('ask reaches the API on a sibling host, and what the page asks only when it is scrolled or clicked', async () => {
  const world = await open();
  const sibling = await world.run('ask', 'home', at('/shelf'), `${village.sibling}/api/shelf`, '--like', '/api/shelf');
  assert.match(sibling.out, /\{"shelf":\["saw"\]\}/, sibling.err);
  const late = await world.run('ask', 'home', at('/late'), at('/api/late'), '--like', '/api/late');
  assert.match(late.out, /\{"late":\["rake"\]\}/, late.err);
  const clicked = await world.run('ask', 'home', at('/search'), at('/api/hours'), '--like', '/api/search', '--click', 'Search');
  assert.equal(clicked.code, 0, clicked.err);
  assert.match(clicked.err, /held back: POST .*\/api\/search/);
  assert.equal(reached(world, '/api/search'), 0);
});

test('ask keeps the refusals and the pace of call, and takes text and JSON only', async () => {
  const world = await open();
  const locked = await world.run('ask', 'home', at('/'), at('/api/locked'), '--out', 'locked');
  assert.equal(locked.code, 4, locked.err);
  assert.match(JSON.parse(world.files('locked')['result.json']!).missing[0], /refused \(403\)/);
  assert.equal(reached(world, '/api/locked'), 1);
  const twice = await world.run('ask', 'home', at('/'), at('/api/twice'));
  assert.match(twice.out, /twice/, twice.err);
  assert.match(twice.err, /says to wait \(429\)/);
  const picture = await world.run('ask', 'home', at('/'), at('/poster'), '--out', 'poster');
  assert.equal(picture.code, 1, picture.err);
  assert.deepEqual(Object.keys(world.files('poster')), ['result.json']);
  const csv = await world.run('ask', 'home', at('/'), at('/files/catalogue.csv'), '--out', 'csv');
  assert.match(csv.out, /ladder,2/, csv.err);
  assert.ok(world.files('csv')['answer.txt']);
  assert.equal((await world.run('ask', 'home', at('/'), 'file:///made-up/notes.txt')).code, 2);
  assert.equal((await world.run('ask', 'home', at('/'))).code, 2);
});

test('without --like the cookies go along only within one site', () => {
  assert.ok(sameSite('https://www.example.com/a', 'https://api.example.com/b'));
  assert.ok(!sameSite('https://one.example', 'https://two.example'));
  assert.ok(!sameSite('http://example.com', 'https://example.com'));
  assert.ok(!sameSite('http://192.0.2.1', 'http://192.0.2.2'));
  assert.ok(!sameSite(village.origin, village.elsewhere));
});
