import assert from 'node:assert/strict';
import test from 'node:test';
import { openWorld, type World } from '../../sim/world.ts';
import { village } from '../../sim/worlds/village.ts';

const at = (path: string) => `${village.origin}${path}`;
const FOLDER = /concierge write --yes "(.*)"/;

type Tools = {
  call(address: string, options?: object): Promise<{ status: number; json(): { asked: string } }>;
  page: { goto(address: string): Promise<unknown> };
  args: { to: string; file?: string; fail?: string };
  file(path: string): unknown;
  done(entry: unknown): Promise<void>;
  log(line: string): void;
  memory: { writes?: number };
};

/** The page, as the script sees it: a name that the test changes. */
async function writing(change?: (tools: Tools) => unknown) {
  const world = await openWorld({ description: village });
  const page = { name: 'Tools', changed: 0 };
  world.computer.scripts.set('rename', {
    about: 'Does: renames.\n',
    run: () => {},
    writer: {
      async plan(given) {
        const { args, file, page: tab } = given as unknown as Tools;
        await tab.goto(at('/'));
        return { what: [`the list "${page.name}" gets the name "${args.to}"`, ...(args.file ? [file(args.file)] : [])], before: { name: page.name } };
      },
      async change(given) {
        const tools = given as unknown as Tools;
        page.changed++;
        if (change) return change(tools);
        await tools.call('/api/search', { method: 'POST', body: { q: tools.args.to } });
        await tools.done({ renamed: page.name });
        page.name = tools.args.to;
        tools.memory.writes = (tools.memory.writes ?? 0) + 1;
        return `the list has the name "${tools.args.to}"`;
      },
    },
  });
  const plan = async (...more: string[]) => {
    const ran = await world.run('write', 'home', 'rename', '--to', 'Spring', ...more);
    return { ran, folder: FOLDER.exec(ran.out)?.[1] ?? '' };
  };
  const posts = () => world.computer.reached.filter((one) => one.method === 'POST' && one.address.includes('/api/'));
  return { world, page, plan, posts };
}
const json = (world: World, folder: string, file = 'result.json') => JSON.parse(world.files(folder)[file]!);

test('the first step changes nothing, ends with 1 and prints the words; the yes does exactly that, once', async () => {
  const { world, page, plan, posts } = await writing();
  const { ran, folder } = await plan();
  assert.equal(ran.code, 1, ran.err);
  assert.match(ran.out, /^this would change the page:\n {2}the list "Tools" gets the name "Spring"\nbefore: .*before\.json\nNothing is changed\./);
  assert.equal(posts().length, 0);
  assert.equal(page.changed, 0);
  assert.deepEqual(json(world, folder, 'before.json'), { name: 'Tools' });
  const yes = await world.run('write', '--yes', folder);
  assert.equal(yes.code, 0, yes.err);
  assert.match(yes.out, /changed: the list has the name "Spring"/);
  assert.equal(posts()[0]!.body, '{"q":"Spring"}');
  assert.deepEqual(json(world, folder, 'done.json'), [{ renamed: 'Tools' }]);
  const again = await world.run('write', '--yes', folder);
  assert.equal(again.code, 2);
  assert.match(again.err, /was used/);
  assert.equal(page.changed, 1);
});

test('words with secret names are printed, saved and compared as they are', async () => {
  const world = await openWorld({ description: village });
  const words = 'the password of the shed: token=made-up-1, ?code=made-up-2';
  world.computer.scripts.set('note', { about: null, run: () => {}, writer: { plan: () => ({ what: words, before: { token: 'made-up-1' } }), change: () => 'noted' } });
  const ran = await world.run('write', 'note');
  assert.ok(ran.out.includes(words), ran.out);
  const folder = FOLDER.exec(ran.out)![1]!;
  assert.deepEqual(json(world, folder, 'plan.json').what, [words]);
  assert.deepEqual(json(world, folder, 'before.json'), { token: 'made-up-1' });
  assert.equal((await world.run('write', '--yes', folder)).code, 0);
});

test('a page that changed between the plan and the yes is left alone, and that yes is spent', async () => {
  const { world, page, plan, posts } = await writing();
  const { folder } = await plan();
  page.name = 'Rakes';
  const yes = await world.run('write', '--yes', folder);
  assert.equal(yes.code, 1);
  assert.match(yes.err, /planned: the list "Tools"[\s\S]*now: {5}the list "Rakes"[\s\S]*differs from before\.json[\s\S]*nothing is changed/);
  assert.equal(posts().length + page.changed, 0);
  page.name = 'Tools';
  assert.equal((await world.run('write', '--yes', folder)).code, 2);
});

test('a file that goes out is named by Concierge, and one that changed since does not go', async () => {
  let got: unknown = 'never';
  const { world, plan, page } = await writing(async (tools) => {
    got = await (tools.file as (path: string) => Promise<Uint8Array | undefined>)('leaflet.txt');
    return 'put';
  });
  world.computer.files.set(`${world.computer.folder}/leaflet.txt`, 'one');
  const first = await plan('--file', 'leaflet.txt');
  assert.match(first.ran.out, /the file "leaflet\.txt", 3 bytes, SHA-256 [\da-f]{16}\n/);
  world.computer.files.set(`${world.computer.folder}/leaflet.txt`, 'two');
  assert.equal((await world.run('write', '--yes', first.folder)).code, 1);
  assert.equal(page.changed, 0);
  const second = await plan('--file', 'leaflet.txt');
  assert.equal((await world.run('write', '--yes', second.folder)).code, 0);
  assert.equal(new TextDecoder().decode(got as Uint8Array), 'two');
});

test('after 429 to a change nothing is sent again, result.json says that nobody knows how much arrived, and the plan is spent', async () => {
  const { world, plan, posts } = await writing(async ({ call, done }) => {
    await call(at('/api/search'), { method: 'POST', body: 'first' });
    await done({ sent: 'first' });
    await call(at('/api/twice'), { method: 'POST', body: 'second' });
  });
  const { folder } = await plan();
  const yes = await world.run('write', '--yes', folder);
  assert.equal(yes.code, 4, yes.err);
  assert.match(yes.err, /not sent a second time/);
  assert.equal(posts().filter((one) => one.address.includes('twice')).length, 1);
  assert.deepEqual(json(world, folder, 'done.json'), [{ sent: 'first' }]);
  assert.match(json(world, folder).missing.join(' '), /nobody knows how much of it arrived/);
  assert.equal((await world.run('write', '--yes', folder)).code, 2);
});

test('plan only reads, run knows nothing of write.mjs, scripts marks it, and another computer cannot write', async () => {
  const world = await openWorld({ description: village });
  world.computer.scripts.set('eager', {
    about: null, run: () => {},
    writer: { plan: async (tools) => { await (tools as unknown as Tools).call(at('/api/search'), { method: 'POST' }); return { what: 'x' }; }, change: () => {} },
  });
  const eager = await world.run('write', 'eager');
  assert.equal(eager.code, 1);
  assert.match(eager.err, /call only reads/);
  assert.equal(world.computer.reached.filter((one) => one.method === 'POST').length, 0);
  assert.equal((await world.run('run', 'eager')).code, 0);
  assert.match((await world.run('scripts')).out, /eager \(changes the page\)/);
  const far = await world.run('write', '--asked-from-far', 'home', 'home', 'eager');
  assert.equal(far.code, 2);
  assert.match(far.err, /only on the computer with the browser/);
  assert.equal((await world.run('write', '--yes', '/made-up/nothing')).code, 2);
  assert.equal((await world.run('write', '--yes', '/made-up/nothing', '--to', 'x')).code, 2);
  world.computer.scripts.set('plain', { about: null, run: () => {} });
  assert.match((await world.run('write', 'plain')).err, /changes no page/);
});

test('of two yeses to one plan at once, one changes the page', async () => {
  const { world, page, plan } = await writing();
  const { folder } = await plan();
  await world.hold('use');
  const first = await world.start('write', '--yes', folder);
  const second = await world.start('write', '--yes', folder);
  await world.release('use');
  assert.deepEqual([await first.done, await second.done].sort(), [0, 2]);
  assert.equal(page.changed, 1);
  assert.deepEqual(json(world, folder).missing, []);
  assert.equal(json(world, folder).asked.step, 'change');
});

test('a yes that comes while the browser is busy with the first leaves its results alone', async () => {
  const { world, plan } = await writing();
  const { folder } = await plan();
  await world.hold('answer');
  const first = await world.start('write', '--yes', folder);
  const second = await world.run('write', '--yes', folder, '--wait', '0');
  const during = world.files(folder)['result.json'];
  await world.release('answer');
  assert.equal(await first.done, 0, first.err);
  assert.notEqual(second.code, 0);
  assert.doesNotMatch(during!, /busy/);
});

test('a folder that holds a plan takes no second one', async () => {
  const { world, plan } = await writing();
  const { folder } = await plan('--out', 'mine');
  const before = world.files(folder);
  const again = await world.run('write', 'home', 'rename', '--to', 'Autumn', '--out', 'mine');
  assert.equal(again.code, 2, again.err);
  assert.match(again.err, /already holds a plan/);
  assert.deepEqual(world.files(folder), before);
});

test('before the change begins, result.json says that it has and that nobody knows how it ended', async () => {
  const { world, plan } = await writing(() => new Promise(() => {}));
  const { folder } = await plan();
  const yes = await world.start('write', '--yes', folder);
  await world.move({ kill: world.commands.findIndex((one) => one.pid === yes.pid) });
  assert.equal(json(world, folder).asked.step, 'change');
  assert.match(json(world, folder).missing.join(' '), /has begun and nobody knows yet how it ended/);
});

test('the plan keeps the whole path of its script', async () => {
  const { world, plan } = await writing();
  const { folder } = await plan();
  assert.equal(json(world, folder, 'plan.json').script, '/made-up/scripts/rename');
  assert.equal((await world.run('write', '--yes', folder)).code, 0);
});
