import assert from 'node:assert/strict';
import test from 'node:test';
import { madeUpDayOfTwo, openTwo } from '../../sim/two.ts';
import { village } from '../../sim/worlds/village.ts';
import { openWorld } from '../../sim/world.ts';

const at = (path: string) => `${village.origin}${path}`;
const FOLDER = /written: (.*)/;

test('a command on the other computer runs where the browser is, and its words and files come back', async () => {
  const two = await openTwo(village);
  await two.serve();
  const ran = await two.run('look', 'garden', at('/'));
  assert.equal(ran.code, 0, ran.err);
  const folder = FOLDER.exec(ran.out + ran.err)![1]!;
  assert.ok(two.attic.files(folder)['page.txt'], ran.out);
  assert.doesNotMatch(ran.out + ran.err, /data\/local\/far|‹/);
  assert.deepEqual([...two.laptop.computer.results.keys()].filter((path) => path.includes('/far/')), []);
});

test('a profile that is not in the list ends with 2 and names those that are, and other commands say where they work', async () => {
  const two = await openTwo(village);
  await two.serve();
  const home = await two.run('look', 'home', at('/'));
  assert.equal(home.code, 2, home.err);
  assert.match(home.err, /may not use the profile "home"; it may use: garden/);
  const closing = await two.run('close', 'garden');
  assert.equal(closing.code, 2);
  assert.match(closing.err, /works only on the computer with the browser/);
});

test('a script runs by its name, what it saves comes back, and the list says on which computer it lies', async () => {
  const two = await openTwo(village);
  two.laptop.learn('count', async (tools) => { await (tools as { save(name: string, data: unknown): Promise<unknown> }).save('n.txt', '7\n'); });
  await two.serve();
  const ran = await two.run('run', 'garden', 'count', '--out', 'kept');
  assert.equal(ran.code, 0, ran.err);
  assert.equal(two.attic.files('kept')['n.txt'], '7\n');
  assert.match(two.attic.files('kept')['result.json']!, /"profile": "garden"/);
  assert.match((await two.run('scripts', 'garden')).out, /on laptop\ncount/);
});

test('with nobody answering the command says so, waits, and ends with 75; with serve it goes on', async () => {
  const two = await openTwo(village);
  const waiting = await two.attic.start('look', 'garden', at('/'), '--wait', '5');
  await waiting.says(/waits for the computer with the browser/);
  await two.later(6 * 60_000);
  assert.equal(await waiting.done, 75);
  const next = await two.attic.start('look', 'garden', at('/'));
  await two.serve();
  assert.equal(await next.done, 0, next.err);
});

test('a line that breaks in the middle ends the command with 1 here and stops it there, and nothing is asked again', async () => {
  const two = await openTwo(village);
  let runs = 0;
  two.laptop.learn('slow', async () => { runs++; await new Promise(() => {}); });
  await two.serve();
  const ran = await two.attic.start('run', 'garden', 'slow');
  two.net.cut();
  assert.equal(await ran.done, 1);
  assert.match(ran.err, /broke before the command ended/);
  await two.later(20_000);
  assert.equal(runs, 1);
  assert.equal(two.laptop.commands.filter((one) => one.argv[0] === 'run' && one.code === null).length, 0);
});

test('Ctrl-C ends the command on both computers, and stopping serve ends what it started', async () => {
  const two = await openTwo(village);
  two.laptop.learn('slow', async () => { await new Promise(() => {}); });
  const serving = await two.serve();
  const first = await two.attic.start('run', 'garden', 'slow');
  const running = () => two.laptop.commands.filter((one) => one.argv[0] === 'run' && one.code === null).length;
  assert.equal(running(), 1);
  await two.attic.move({ stop: two.attic.commands.findIndex((one) => one.pid === first.pid) });
  assert.equal(await first.done, 130);
  await two.laptop.move({ later: 1000 });
  assert.equal(running(), 0);
  const second = await two.attic.start('run', 'garden', 'slow');
  await two.laptop.move({ stop: two.laptop.commands.findIndex((one) => one.pid === serving.pid) });
  assert.equal(await second.done, 1);
  assert.equal(running(), 0);
});

test('status on the asking computer says whether the other one answers and which profiles it may use', async () => {
  const two = await openTwo(village);
  const before = await two.run('status');
  assert.equal(before.code, 3, before.out);
  await two.serve();
  const after = await two.run('status');
  assert.equal(after.code, 0, after.out + after.err);
  assert.match(after.out, /works: laptop answers; this computer may use: garden/);
});

test('two agents at once each get their own answer and their own files', async () => {
  const two = await openTwo(village);
  await two.serve();
  await two.move({ laptop: { hold: 'write' } });
  const agents = [1, 2].map((n) => two.attic.start('run', 'garden', 'mark', `--tag=tag-${n}-end`, '--out', `/made-up/asked/${n}`));
  const [first, second] = [await agents[0]!, await agents[1]!];
  await two.move({ laptop: { release: 'write' } });
  await two.later(1000);
  assert.deepEqual([await first.done, await second.done], [0, 0], first.err + second.err);
  two.check();
  assert.equal(two.attic.files('/made-up/asked/1')['tag.txt'], 'tag-1-end');
  assert.equal(two.attic.files('/made-up/asked/2')['tag.txt'], 'tag-2-end');
});

test('a line that falls silent counts as broken after half a minute, and is made again', async () => {
  const two = await openTwo(village);
  await two.serve();
  await two.move({ laptop: { hold: 'write' } });
  const ran = await two.attic.start('run', 'garden', 'mark', '--tag=tag-1-end', '--out', '/made-up/asked/1');
  await two.move({ line: 'silent' });
  for (let i = 0; i < 4; i++) await two.later(10_000);
  assert.equal(await ran.done, 1);
  await two.move({ laptop: { release: 'write' } });
  await two.move({ line: 'back' });
  for (let i = 0; i < 4; i++) await two.later(16_000);
  const next = await two.run('run', 'garden', 'mark', '--tag=tag-2-end', '--out', '/made-up/asked/2');
  assert.equal(next.code, 0, next.err);
});

test('a laptop that slept makes its lines anew when it wakes', async () => {
  const two = await openTwo(village);
  await two.serve();
  await two.move({ lid: 'shut' });
  const ran = await two.attic.start('look', 'garden', at('/'));
  for (let i = 0; i < 6; i++) await two.later(20_000);
  await two.move({ lid: 'open' });
  for (let i = 0; i < 3; i++) await two.later(16_000);
  assert.equal(await ran.done, 0, ran.err);
});

test('two versions that do not understand each other say which side to update', async () => {
  const old = await openTwo(village);
  old.laptop.computer.speaks = 0;
  await old.laptop.start('serve');
  const onLaptop = await old.run('look', 'garden', at('/'));
  assert.equal(onLaptop.code, 1);
  assert.match(onLaptop.err, /update concierge on the computer with the browser \(laptop\)/);
  const newer = await openTwo(village);
  newer.laptop.computer.speaks = 2;
  await newer.laptop.start('serve');
  assert.match((await newer.run('look', 'garden', at('/'))).err, /update concierge on this computer/);
  const bare = await openTwo(village);
  bare.net.hosts.set('attic', { computer: bare.attic.computer, listen: () => null, refuses: 'concierge: there is no command "listen"\nsee "concierge help"' });
  const serving = await bare.laptop.start('serve');
  await serving.says(/update concierge on attic/);
});

test('a second computer with a browser takes the desk once, and the first comes back after ten minutes, breaking no command', async () => {
  const two = await openTwo(village);
  const desktop = await openWorld({ description: village, net: two.net, profiles: ['garden'] });
  desktop.computer.called = 'desktop';
  desktop.computer.config = two.laptop.computer.config;
  const held = Promise.withResolvers<void>();
  desktop.learn('slow', async () => { await held.promise; });
  const first = await two.serve();
  const second = await desktop.start('serve');
  await second.says(/connected to attic/);
  const listens = () => two.attic.commands.filter((one) => one.argv[0] === 'listen').length;
  const pass = async (ms: number) => { await two.later(ms); await desktop.move({ later: ms }); };
  const running = await two.attic.start('run', 'garden', 'slow');
  for (let i = 0; i < 12; i++) await pass(10_000);
  assert.equal(listens(), 2);
  assert.equal(first.err.match(/took over/g)?.length, 1, first.err);
  assert.doesNotMatch(second.err, /took over/);
  for (let i = 0; i < 60; i++) await pass(10_000);
  assert.equal(listens(), 3);
  assert.equal(running.code, null, running.err);
  held.resolve();
  for (let i = 0; i < 3; i++) await pass(10_000);
  assert.equal(await running.done, 0, running.err);
});

test('after a broken line a new ask is not passed over, and a command that will not stop is killed', async () => {
  const two = await openTwo(village);
  two.laptop.learn('slow', async () => { await new Promise(() => {}); });
  await two.serve();
  two.laptop.computer.deaf = true;
  const stuck = await two.attic.start('run', 'garden', 'slow');
  two.net.cut();
  assert.equal(await stuck.done, 1);
  two.laptop.computer.deaf = false;
  await two.later(2000);
  // It asks for no turn at the browser, which the stuck command still has.
  const next = await two.attic.start('scripts', 'garden');
  await two.later(1000);
  assert.equal(next.code, 0, next.err);
  const old = two.laptop.commands.find((one) => one.argv[0] === 'run')!;
  assert.ok(!two.laptop.computer.dead.has(old.pid));
  for (let i = 0; i < 6; i++) await two.later(1000);
  assert.ok(two.laptop.computer.dead.has(old.pid));
});

test('from far --wait 0 gets an answer when the browser is free', async () => {
  const two = await openTwo(village);
  await two.serve();
  const ran = await two.run('look', 'garden', at('/'), '--wait', '0');
  assert.equal(ran.code, 0, ran.err);
});

test('a script has its own argument "for", from far too', async () => {
  const two = await openTwo(village);
  two.laptop.learn('whom', (tools) => { const { args, log } = tools as unknown as { args: { for: string }; log(text: string): void }; log(`for ${args.for}`); });
  await two.serve();
  const ran = await two.run('run', 'garden', 'whom', '--for', 'friday');
  assert.equal(ran.code, 0, ran.err);
  assert.match(ran.err, /for friday/);
});

test('a fault in one ask ends that ask with 1 and one sentence, and serve goes on', async () => {
  const two = await openTwo(village);
  await two.serve();
  two.laptop.computer.faults.add('scratch');
  const broken = await two.run('look', 'garden', at('/'));
  assert.equal(broken.code, 1);
  assert.equal(broken.err.trim().split('\n').filter((line) => /scratch broke/.test(line)).length, 1, broken.err);
  assert.equal((await two.run('look', 'garden', at('/'))).code, 0);
});

test('a new serve ends the command that an earlier one left running', async () => {
  const two = await openTwo(village);
  two.laptop.learn('slow', async () => { await new Promise(() => {}); });
  const serving = await two.serve();
  await two.attic.start('run', 'garden', 'slow');
  const left = two.laptop.commands.find((one) => one.argv[0] === 'run')!;
  await two.laptop.move({ kill: two.laptop.commands.findIndex((one) => one.pid === serving.pid) });
  assert.equal(left.code, null);
  await two.serve();
  assert.equal(left.code, 143);
});

test('serve goes on when a command left running does not go away, killed or not', async () => {
  const two = await openTwo(village);
  two.laptop.learn('slow', async () => { await new Promise(() => {}); });
  const serving = await two.serve();
  await two.attic.start('run', 'garden', 'slow');
  await two.laptop.move({ kill: two.laptop.commands.findIndex((one) => one.pid === serving.pid) });
  two.laptop.computer.deaf = two.laptop.computer.unreaped = true;
  const next = await two.laptop.start('serve');
  for (let i = 0; i < 15; i++) await two.later(1000);
  assert.match(next.err, /connected to attic/);
});

test('a file whose name has folders in it is left out and named as missing', async () => {
  const two = await openTwo(village);
  two.laptop.learn('odd', () => {
    const [, files] = [...two.laptop.computer.results].find(([path]) => path.includes('/data/local/far/'))!;
    files.set('..\\up.txt', 'no');
  });
  await two.serve();
  const ran = await two.run('run', 'garden', 'odd', '--out', 'kept');
  assert.equal(ran.code, 0, ran.err);
  assert.deepEqual(Object.keys(two.attic.files('kept')), ['result.json']);
  assert.match(JSON.parse(two.attic.files('kept')['result.json']!).missing.join(), /up\.txt/);
});

test('in sixty made-up days of two computers what must always hold holds', async () => {
  for (let seed = 1; seed <= 60; seed++) {
    const two = await openTwo(village);
    await madeUpDayOfTwo(two, village.origin, seed).catch((broken: Error) => {
      throw new Error(`${broken.message}\nseed ${seed}, played: ${JSON.stringify(two.journal)}`);
    });
  }
});

test('status on the computer with the browser says whether serve runs and which computers are connected', async () => {
  const two = await openTwo(village);
  const { computer } = two.laptop;
  computer.config = { computers: { ...(computer.config as { computers: object }).computers, den: { ssh: 'den', profiles: ['garden'] } } };
  for (const profile of computer.profiles.values()) profile.unsigned = false;
  const status = async () => {
    const asked = await two.laptop.start('status');
    await asked.done;
    return asked;
  };
  const without = await status();
  assert.equal(without.code, 1, without.out);
  assert.match(without.out, /is broken: "concierge serve" does not run, so attic, den cannot use this browser; start it with "concierge serve"/);
  const serving = await two.serve();
  await two.later(1000);
  const connected = await status();
  assert.equal(connected.code, 0, connected.out);
  assert.match(connected.out, /\. "concierge serve" runs: attic connected, den not connected\n$/);
  two.net.cut();
  await two.later(100);
  assert.match((await status()).out, /attic not connected, den not connected/);
  await two.laptop.move({ kill: two.laptop.commands.findIndex((one) => one.pid === serving.pid) });
  assert.equal((await status()).code, 1);
});

test('status on the asking computer tells a computer with no connection recorded from one that is not connected now', async () => {
  const two = await openTwo(village);
  const never = await two.run('status');
  assert.equal(never.code, 3, never.out);
  assert.match(never.out, /no connection to a computer with a browser is recorded here yet.*"computers": \{ "attic": \{ "ssh": .*"profiles": .*"concierge serve"/);
  await two.serve();
  await two.later(1000);
  await two.move({ lid: 'shut' });
  for (let i = 0; i < 4; i++) await two.later(10_000);
  const asleep = await two.run('status');
  assert.equal(asleep.code, 3, asleep.out);
  assert.match(asleep.out, /laptop was connected and is not now, since \d\d:\d\d:\d\d \(it may sleep\)/);
  await two.later(26 * 3_600_000);
  assert.match((await two.run('status')).out, /since \d{4}-\d\d-\d\d \d\d:\d\d:\d\d \(it may sleep\)/);
});

const HOME = /\/made-up\/home/;

test('what serve says of a thrown ask names no folder of its computer, and its own line names the file', async () => {
  const two = await openTwo(village);
  two.laptop.computer.config = { ...two.laptop.computer.config as object, profiles: { garden: { quiet: true } } };
  const serving = await two.serve();
  two.laptop.computer.faults.add('scratch');
  const broken = await two.run('look', 'garden', at('/'));
  assert.equal(broken.code, 1);
  assert.match(broken.err, /it did not come through; the whole reason is kept on laptop, in data\/local\/why\/garden\//);
  assert.doesNotMatch(broken.err, HOME);
  assert.match(serving.err, /the whole reason is in \/made-up\/home\/\S*data\/local\/why\/garden\//);
});

test('no path of the computer with the browser goes over, from serve itself or from the command it started', async () => {
  const two = await openTwo(village);
  const paths = `EACCES: permission denied, open '/made-up/home/My Things/a b.txt', then /made-up/home/.oma/concierge/data/x and /opt/made-up/tool`;
  two.laptop.learn('throws', () => { throw new Error(paths); });
  const serving = await two.serve();
  const ran = await two.run('run', 'garden', 'throws', '--out', 'kept');
  const said = ran.err + two.attic.files('kept')['result.json'];
  assert.match(said, /EACCES: permission denied/);
  assert.doesNotMatch(said, /made-up\/(home|tool)|My Things|\.oma/);
  two.laptop.computer.spawn = () => { throw new Error(paths); };
  const broken = await two.run('look', 'garden', at('/'));
  assert.equal(broken.code, 1);
  assert.match(broken.err, /EACCES: permission denied/);
  assert.doesNotMatch(broken.err, /made-up\/(home|tool)|My Things|\.oma/);
  assert.match(serving.err, /made-up\/home\/My Things/);
});
