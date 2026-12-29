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
  const refused = await world.run('look', '--asked-from-far', 'home', 'home', 'http://localhost/private-folder', '--out', 'far');
  assert.equal(refused.code, 2);
  assert.doesNotMatch(refused.err, /private-folder/);
});

/** What was kept of the failures of a profile, on this computer alone. */
const kept = (world: World, profile = 'home') => world.computer.why.get(profile) ?? [];

test('a failed command of a quiet profile says the kind, the status and the site, and names the file with the whole reason', async () => {
  const world = await quiet();
  world.learn('refused', async (tools) => {
    await (tools as unknown as { call(address: string): Promise<unknown> }).call(at('/refused?whom=ada'));
  });
  world.learn('throws', async (tools) => {
    const { page, call } = tools as unknown as { page: { goto(address: string): Promise<unknown> }; call(address: string): Promise<unknown> };
    await page.goto(at('/'));
    await call(at('/api/hours'));
    throw new Error(`no ladder at ${at('/private-folder')}`);
  });
  const refused = await world.run('run', 'home', 'refused', '--out', 'refused');
  const site = village.origin.replaceAll('.', '\\.');
  assert.match(refused.err, new RegExp(`the page refused \\(403\\): ${site}\\. Stopped.*the whole reason is in \\S*data/local/why/home/`));
  assert.match(kept(world).at(-1)!, /\/refused\?whom=ada/);
  assert.doesNotMatch(refused.err, /\.;/);
  const thrown = await world.run('run', 'home', 'throws', '--out', 'thrown');
  assert.match(thrown.err, new RegExp(`the script threw, after 200 of ${site}; the whole reason is in \\S*data/local/why/home/`));
  assert.match(kept(world).at(-1)!, /no ladder at .*private-folder/);
  assert.match(world.files('thrown')['result.json']!, /the script threw, after 200 of/);
  assert.doesNotMatch(all(world), PRIVATE);
});

test('a profile that is not quiet keeps no reasons, and forget takes away those of a quiet one', async () => {
  const world = await quiet();
  world.learn('throws', () => { throw new Error('no ladder'); });
  await world.run('run', 'home', 'throws');
  assert.equal(kept(world).length, 1);
  assert.equal((await world.run('forget', 'home', '--yes')).code, 0);
  assert.deepEqual(kept(world), []);
  world.computer.config = {};
  await world.run('profiles', 'add', 'home');
  await world.run('run', 'home', 'throws');
  assert.deepEqual(kept(world), []);
});

test('the alarm of a quiet schedule carries the kind and the site, and the whole reason stays on this computer', async () => {
  const world = await quiet();
  world.learn('job', async (tools) => {
    await (tools as unknown as { call(address: string): Promise<unknown> }).call(at('/refused?whom=ada'));
  });
  world.computer.config = { profiles: { home: { quiet: true } }, schedules: { daily: { profile: 'home', script: 'job', every: '5m' } }, alarm: ['tell'] };
  await world.start('serve');
  for (let turn = 0; turn < 20 && !world.computer.told.length; turn++) await world.move({ later: 0 });
  const said = String([...world.computer.results].find(([path]) => path.includes('schedule-'))![1].get('said.txt'));
  assert.ok(said.includes(`the page refused (403): ${village.origin}. Stopped`), said);
  assert.match(said, /data\/local\/why\/home\//);
  assert.match(kept(world).at(-1)!, /whom=ada/);
  assert.doesNotMatch(all(world), PRIVATE);
});

const KEPT = 'the whole reason is in \\S*data/local/why/home/';
/** The line and `result.json` say the kind and name the file, and the file holds the whole reason. */
function saysKind(world: World, ran: { err: string }, folder: string, kind: string, reason: RegExp) {
  const said = new RegExp(`${kind}; ${KEPT}`);
  assert.match(ran.err, said);
  assert.match(JSON.parse(world.files(folder)['result.json']!).missing[0], said);
  assert.match(kept(world).at(-1)!, reason);
}

test('a Chromium that did not start has its kind, and the file holds why', async () => {
  const world = await quiet();
  world.computer.cannotStart = 'Chromium lacks a library';
  world.learn('job', () => {});
  const ran = await world.run('run', 'home', 'job', '--out', 'one');
  saysKind(world, ran, 'one', 'Chromium did not start for "home"', /lacks a library/);
});

test('a file that a script could not save has its kind, and its name stays on the computer', async () => {
  const world = await quiet();
  world.learn('job', async (tools) => {
    world.computer.faults.add('write');
    void (tools as unknown as { save(name: string, data: string): Promise<unknown> }).save('borrower-ada.txt', 'x').catch(() => {});
  });
  const ran = await world.run('run', 'home', 'job', '--out', 'one');
  saysKind(world, ran, 'one', 'a file that the script saves could not be saved', /borrower-ada\.txt/);
  assert.doesNotMatch(ran.err + JSON.parse(world.files('one')['result.json']!).missing.join(), /borrower-ada/);
});

test('a script that does not load, a script that threw and a failure with a sentence of its own each leave a file', async () => {
  const world = await quiet();
  world.learn('throws', () => { throw new Error(`no ladder at ${at('/private-folder')}`); });
  world.learn('asks', async (tools) => {
    await (tools as unknown as { call(address: string): Promise<unknown> }).call(at('/api/hours'));
  });
  saysKind(world, await world.run('run', 'home', 'throws', '--out', 'one'), 'one', 'the script threw', /private-folder/);
  saysKind(world, await world.run('run', 'home', 'asks', '--most', '0', '--out', 'two'), 'two', 'the most it may; --most <n> raises it', /most it may/);
  assert.equal(kept(world).length, 2);
});

test('what was thrown outside a script is named in result.json by its kind and its file', async () => {
  const world = await quiet();
  world.computer.faults.add('write');
  const ran = await world.run('look', 'home', at('/'), '--out', 'one');
  assert.equal(ran.code, 1);
  saysKind(world, ran, 'one', 'it did not come through', /write broke/);
  assert.equal(kept(world).length, 1);
});
