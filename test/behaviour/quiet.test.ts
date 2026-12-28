import assert from 'node:assert/strict';
import test from 'node:test';
import { openWorld, type World } from '../../sim/world.ts';
import { village } from '../../sim/worlds/village.ts';

const at = (path: string) => `${village.origin}${path}`;
// What a quiet profile keeps to itself: a path, a query, a value of an argument, a title.
const PRIVATE = /private-folder|whom=ada|borrower-ada|Ladder|A long|\/api\/|\/tool\b/;

async function quiet() {
  const world = await openWorld({ description: village });
  world.computer.config = { profiles: { home: { quiet: true } } };
  return world;
}
/** All that was said, written and kept, beside the answers that a person's own command prints. */
const all = (world: World, printed: string[] = []) => [
  ...printed, ...world.commands.map((one) => one.err),
  ...[...world.computer.results.values()].flatMap((files) => [...files].filter(([name]) => !['page.txt', 'page.html', 'answer.json', 'answer.txt'].includes(name)).map(([name, data]) => `${name} ${String(data)}`)),
  ...[...world.computer.memory.values()].flatMap((parts) => [...parts].filter(([part]) => part.endsWith('headers')).map(([, text]) => text.replace(/"headers":\{[^}]*\}/g, ''))),
  world.computer.schedules ?? '',
].join('\n');

test('a run of a quiet profile names its sites and counts, and no address and no value, also when it fails', async () => {
  const world = await quiet();
  world.learn('job', async (tools) => {
    const { call, args } = tools as unknown as { call(address: string, options?: object): Promise<unknown>; args: { whom: string; fail?: string } };
    await call(at('/api/tools?page=1&whom=ada'), { like: '/api/tools', page: at('/tools') });
    if (args.fail) await call(at('/refused?in=private-folder&whom=ada'));
  });
  assert.equal((await world.run('run', 'home', 'job', '--whom', 'borrower-ada', '--out', 'one')).code, 0);
  const failed = await world.run('run', 'home', 'job', '--whom', 'borrower-ada', '--fail', 'yes', '--out', 'two');
  assert.equal(failed.code, 4);
  assert.doesNotMatch(all(world, world.commands.map((one) => one.out)), PRIVATE);
  const result = JSON.parse(world.files('one')['result.json']!);
  assert.deepEqual([result.sites, result.requests.sent, result.got, result.asked.args], [[village.origin], 1, [], ['whom']]);
});

test('what a script throws, and a refusal, name no address for a quiet profile', async () => {
  const world = await quiet();
  world.learn('throws', () => { throw new Error(`no ladder at ${at('/private-folder')}`); });
  world.learn('refused', async (tools) => {
    await (tools as unknown as { call(address: string): Promise<unknown> }).call(at('/refused?whom=ada'));
  });
  const thrown = await world.run('run', 'home', 'throws');
  assert.equal(thrown.code, 1);
  const refused = await world.run('run', 'home', 'refused');
  assert.equal(refused.code, 4);
  assert.match(refused.err, /the page refused \(403\): http:\/\/tools\.hollowmere\.example\. Stopped/);
  assert.doesNotMatch(all(world), PRIVATE);
});

test('requests, look and ask of a quiet profile write no address, argument or title, and still print their answer', async () => {
  const world = await quiet();
  const listed = await world.run('requests', 'home', at('/tools'), '--match', '/api/', '--out', 'listed');
  assert.match(listed.out, /\/api\/tools\?page=1/);
  await world.run('look', 'home', at('/tool/ladder'), '--out', 'looked');
  await world.run('ask', 'home', at('/tools'), at('/api/hours'), '--like', '/api/tools', '--out', 'asked');
  await world.run('look', 'home', at('/refused'), '--out', 'refused');
  await world.run('ask', 'home', at('/search'), at('/api/hours'), '--click', 'Search');
  assert.doesNotMatch(all(world), PRIVATE);
  assert.match(world.files('looked')['page.txt']!, /A long ladder/);
});

test('a command from another computer is refused without the address for a quiet profile', async () => {
  const world = await quiet();
  const refused = await world.run('look', 'home', 'http://localhost/private-folder', '--asked-from-far', 'home', '--out', 'far');
  assert.equal(refused.code, 2);
  assert.doesNotMatch(refused.err, /private-folder/);
});
