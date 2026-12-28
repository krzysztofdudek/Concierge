import assert from 'node:assert/strict';
import test from 'node:test';
import { openWorld, type World } from '../../sim/world.ts';
import { village } from '../../sim/worlds/village.ts';

const at = (path: string) => `${village.origin}${path}`;
const MINUTE = 60_000;

type Tools = {
  page: { goto(address: string): Promise<unknown> };
  call(address: string): Promise<unknown>;
  memory: { seen?: number };
  save(name: string, data: unknown): Promise<unknown>;
  args: Record<string, unknown>;
  log(line: string): void;
};

/** What the learned script does when it runs: it saves, fails, or asks. */
type Day = { fails: boolean; saves: boolean; path: string; runs: number; hangs: boolean };

const every = (more: object = {}) => ({ profile: 'home', script: 'new-tools', every: '5m', ...more });

async function serving(schedules: Record<string, object>, { profiles = ['home'], alarm = ['tell'] as string[] | null } = {}) {
  const world = await openWorld({ description: village, profiles });
  const day: Day = { fails: false, saves: false, path: '/api/hours', runs: 0, hangs: false };
  world.learn('new-tools', async (given) => {
    const { page, call, save, log } = given as unknown as Tools;
    day.runs++;
    log(`run ${day.runs}`);
    await page.goto(at('/'));
    await call(at(day.path));
    if (day.saves) await save('new.json', ['ladder']);
    if (day.hangs) await new Promise(() => {});
    if (day.fails) throw new Error('a part did not come');
  });
  world.computer.config = { schedules, ...(alarm ? { alarm } : {}) };
  const serve = await world.start('serve');
  await settle(world);
  return { world, day, serve };
}
/** Until every run has ended and only `serve` waits. */
async function settle(world: World) {
  for (let turn = 0; turn < 200; turn++) {
    await world.move({ later: 0 });
    const going = world.commands.filter((one) => one.argv[0] === 'run' && one.code === null && !world.computer.dead.has(one.pid));
    const waits = going.map((one) => world.computer.sleepers.get(one.pid)).filter((until) => until !== undefined);
    if (waits.length) await world.move({ later: Math.max(0, Math.min(...waits) - world.computer.now) });
    else if (!going.length) return;
  }
}
async function minutes(world: World, count: number) {
  for (let one = 0; one < count; one++) {
    await world.move({ later: MINUTE });
    await settle(world);
  }
}
const folders = (world: World) => [...world.computer.results.keys()].filter((path) => path.includes('schedule-'));
const listed = async (world: World) => (await world.run('schedules')).out;

test('a schedule runs at its times, keeps what was saved and leaves no folder of a run that saved nothing', async () => {
  const { world, day, serve } = await serving({ 'new-tools': every({ args: { days: 1, all: true } }) });
  assert.doesNotMatch(serve.err, /names no computer/);
  assert.equal(day.runs, 1);
  await minutes(world, 4);
  assert.equal(day.runs, 1);
  await minutes(world, 1);
  assert.equal(day.runs, 2);
  assert.deepEqual(folders(world), []);
  day.saves = true;
  await minutes(world, 5);
  assert.deepEqual(folders(world).map((path) => Object.keys(world.files(path)).sort()), [['new.json', 'result.json']]);
  assert.deepEqual(JSON.parse(world.files(folders(world)[0]!)['result.json']!).asked.args, { days: '1', all: true });
  // What was missed while the computer slept is run once.
  await world.move({ later: 3 * 60 * MINUTE });
  await settle(world);
  assert.equal(day.runs, 4);
  assert.match(await listed(world), /new-tools \(home\): new-tools, every 5m\n {4}last: 2031-03-1\d \d\d:\d\d, ended 0\n {4}next: /);
});

test('one alarm for one fault: it gets the name and the folder, and a run that works ends the fault', async () => {
  const { world, day } = await serving({ 'new-tools': every() });
  day.fails = true;
  await minutes(world, 15);
  assert.equal(world.computer.told.length, 1);
  const [command, name, folder] = world.computer.told[0]!;
  assert.deepEqual([command, name], ['tell', 'new-tools']);
  assert.match(world.files(folder!)['said.txt']!, /run 2[\s\S]*a part did not come/);
  const status = await world.run('status');
  assert.equal(status.code, 1);
  assert.match(status.out, /^concierge [\d.]+ is broken: the schedule "new-tools" has an open fault/);
  assert.match(await listed(world), /a fault is open since 2031-03-10 \d\d:\d\d \(ended 1\)/);
  day.fails = false;
  await minutes(world, 5);
  assert.doesNotMatch((await world.run('status')).out, /broken/);
  day.fails = true;
  await minutes(world, 5);
  assert.equal(world.computer.told.length, 2);
});

test('an alarm that did not arrive is tried again with the next failure, and no more once it did', async () => {
  const { world, day } = await serving({ 'new-tools': every() });
  world.computer.alarmEnds = 1;
  day.fails = true;
  await minutes(world, 10);
  assert.equal(world.computer.told.length, 2);
  world.computer.alarmEnds = 0;
  await minutes(world, 20);
  assert.equal(world.computer.told.length, 3);
});

for (const [how, path, code] of [['signed out', '/loans', 3], ['refused', '/api/locked', 4]] as const) {
  test(`after ${how} every schedule of that profile on that site rests, with one alarm, until resume`, async () => {
    const { world, day } = await serving({ first: every(), second: every({ every: '7m' }), other: every({ profile: 'garden' }) }, { profiles: ['home', 'garden'] });
    const before = day.runs;
    assert.equal(before, 3);
    day.path = path;
    await minutes(world, 5);
    assert.equal(day.runs, before + 2, 'first of home and the one of garden');
    day.path = '/api/hours';
    await minutes(world, 30);
    const list = await listed(world);
    assert.match(list, new RegExp(`first[\\s\\S]*rests since .*\\n[\\s\\S]*second[\\s\\S]*rests since[\\s\\S]*other`), list);
    assert.match(list, new RegExp(how === 'signed out' ? 'signed out' : 'the page refused'));
    assert.equal(world.computer.told.length, 2, 'one for each profile');
    assert.match((await world.run('schedules', 'resume', 'home')).out, /go on/);
    assert.match((await world.run('schedules', 'resume', 'garden')).out, /go on/);
    const resting = day.runs;
    await minutes(world, 7);
    assert.ok(day.runs >= resting + 3, `${day.runs} after ${resting}`);
    assert.doesNotMatch((await world.run('status')).out, /broken/, String(code));
  });
}

test('a sign-in that ended lets the resting schedules of its profile go on', async () => {
  const { world, day } = await serving({ 'new-tools': every() });
  day.path = '/loans';
  await minutes(world, 5);
  assert.match(await listed(world), /rests since .*signed out/);
  const sign = await world.start('sign-in', 'home', at('/sign-in'));
  await sign.says(/window of "home" is open/);
  await world.move({ signIn: 'home' });
  await world.move({ closeWindow: 'home' });
  assert.equal(await sign.done, 0, sign.err);
  assert.doesNotMatch(await listed(world), /rests/);
});

test('a busy browser is no fault until twelve runs in a row found it busy', async () => {
  const { world } = await serving({ 'new-tools': every() });
  world.learn('held', async () => { await new Promise(() => {}); });
  const holds = await world.start('run', 'home', 'held');
  await minutes(world, 5 * 11);
  assert.equal(world.computer.told.length, 0);
  // The one that waits for its turn now has its folder, still empty.
  assert.deepEqual(folders(world).filter((path) => Object.keys(world.files(path)).length), []);
  await minutes(world, 10);
  assert.equal(world.computer.told.length, 1);
  assert.match(await listed(world), /ended 75/);
  await world.move({ kill: world.commands.findIndex((one) => one.pid === holds.pid) });
});

test('a run that lasts longer than an hour is ended and is a fault; one that something else ended too', async () => {
  const { world, day } = await serving({ 'new-tools': every() });
  day.hangs = true;
  await minutes(world, 5);
  await minutes(world, 61);
  assert.equal(world.computer.told.length, 1);
  assert.match(world.files(world.computer.told[0]![2]!)['said.txt']!, /longer than an hour/);
  // The next run hangs as well; somebody else ends it: the same fault, so no second alarm.
  const hanging = () => world.commands.findLastIndex((one) => one.argv[0] === 'run' && one.code === null);
  day.hangs = false;
  await world.move({ stop: hanging() });
  await settle(world);
  assert.equal(world.computer.told.length, 1);
  await minutes(world, 5);
  assert.doesNotMatch((await world.run('status')).out, /broken/);
  day.hangs = true;
  await minutes(world, 5);
  await world.move({ stop: hanging() });
  await settle(world);
  assert.equal(world.computer.told.length, 2);
});

test('outside its hours nothing runs, and the next run is named', async () => {
  const { world, day } = await serving({ 'new-tools': every({ between: 'Tue-Fri 06:00-18:00' }) });
  // The made-up day begins on a Monday.
  assert.equal(day.runs, 0);
  assert.match(await listed(world), /next: 2031-03-11 06:00/);
});

test('serve killed or stopped: the next one ends what it left, runs on, and two runs of one schedule never meet', async () => {
  const { world, day, serve } = await serving({ 'new-tools': every() });
  day.hangs = true;
  await minutes(world, 5);
  await world.move({ kill: world.commands.findIndex((one) => one.pid === serve.pid) });
  day.hangs = false;
  await minutes(world, 6);
  const next = await world.start('serve');
  await settle(world);
  await minutes(world, 1);
  assert.equal(day.runs, 3);
  assert.equal(world.computer.told.length, 0);
  day.hangs = true;
  await minutes(world, 5);
  await world.move({ stop: world.commands.findIndex((one) => one.pid === next.pid) });
  await next.done;
  assert.equal(world.computer.told.length, 0);
  assert.equal(world.tabs(), 0);
});

test('serve killed between the alarm and its note sends a second alarm, and no third', async () => {
  const { world, day, serve } = await serving({ 'new-tools': every() });
  day.fails = true;
  await world.hold('tell');
  await minutes(world, 5);
  await world.hold('note');
  await world.release('tell');
  await world.move({ kill: world.commands.findIndex((one) => one.pid === serve.pid) });
  await world.release('note');
  assert.equal(world.computer.told.length, 1);
  await world.start('serve');
  await settle(world);
  await minutes(world, 20);
  assert.equal(world.computer.told.length, 2);
});

test('without an alarm a fault is shown; what is wrong in the settings is said', async () => {
  const { world, day, serve } = await serving({ 'new-tools': every(), odd: { profile: 'home', script: 'new-tools', every: 'often' } }, { alarm: null });
  assert.match(serve.err, /the schedule "odd" needs "every"/);
  day.fails = true;
  await minutes(world, 5);
  assert.equal((await world.run('status')).code, 1);
  const list = await world.run('schedules');
  assert.match(list.err, /no "alarm"/);
  assert.equal((await world.run('schedules', 'resume', 'Nobody!')).code, 2);
  assert.equal((await world.run('schedules', 'stop')).code, 2);
});

const twice = { 'new-tools': every(), second: every() };
const alarms = (world: World) => world.computer.told.map((one) => one[1]).sort();

for (const what of ['note', 'write', 'folder']) {
  test(`where ${what === 'note' ? 'the note cannot be written' : `the disk takes no ${what}`}, serve goes on and each schedule has its one alarm`, async () => {
    const { world, day, serve } = await serving(twice);
    world.computer.full.add(what);
    await minutes(world, 20);
    assert.equal(serve.code, null, serve.err);
    assert.deepEqual(alarms(world), ['new-tools', 'second']);
    world.computer.full.clear();
    await minutes(world, 6);
    assert.doesNotMatch((await world.run('status')).out, /broken/);
    assert.equal(serve.code, null, serve.err);
    assert.ok(day.runs >= 4);
  });
}

test('half a result.json is a fault of its schedule alone', async () => {
  const { world, serve } = await serving({});
  const spawn = world.computer.spawn!;
  world.computer.spawn = (args, heard) => {
    const child = spawn(args, heard);
    const folder = args[args.indexOf('--out') + 1]!;
    return { ...child, done: child.done.then((code) => { if (args[2] === 'broken') world.computer.results.get(folder)!.set('result.json', '{"asked":'); return code; }) };
  };
  world.learn('broken', async () => {});
  world.computer.config = { schedules: { half: every({ script: 'broken' }), whole: every() }, alarm: ['tell'] };
  await minutes(world, 12);
  assert.equal(serve.code, null, serve.err);
  assert.deepEqual(alarms(world), ['half']);
  assert.match(world.files(world.computer.told[0]![2]!)['said.txt']!, /result\.json is not whole/);
});

test('a broken note counts as none, is put aside and named in the log', async () => {
  const { world, day, serve } = await serving({ 'new-tools': every() });
  for (const broken of ['{"runs":', '{}', 'null']) {
    world.computer.schedules = broken;
    const runs = day.runs;
    await minutes(world, 2);
    assert.equal(serve.code, null, serve.err);
    assert.equal(day.runs, runs + 1, broken);
    assert.equal(world.computer.aside_notes.at(-1), broken);
  }
  assert.match(serve.err, /state\.json was broken and is put aside as .*state\.json\.broken/);
  world.computer.schedules = '{';
  assert.equal((await world.run('schedules')).code, 0);
  world.computer.schedules = '{';
  assert.doesNotMatch((await world.run('status')).out, /broken/);
});

test('the hour of a run counts the time the computer was awake', async () => {
  const { world, day } = await serving({ 'new-tools': every() });
  day.hangs = true;
  await minutes(world, 5);
  await world.move({ later: 3 * 60 * MINUTE });
  // While the run hangs nothing else is to come, so the clock alone is moved.
  const pass = async (count: number) => { for (let one = 0; one < count; one++) await world.move({ later: MINUTE }); };
  await pass(30);
  assert.equal(world.computer.told.length, 0);
  await pass(32);
  assert.equal(world.computer.told.length, 1);
});

test('a last run that lies in the future counts for nothing', async () => {
  const { world, day, serve } = await serving({ 'new-tools': every() });
  await world.move({ stop: world.commands.findIndex((one) => one.pid === serve.pid) });
  world.computer.schedules = JSON.stringify({ runs: { 'new-tools': { last: world.computer.now + 86_400_000, code: 0, busy: 0, sites: [] } }, faults: [] });
  const runs = day.runs;
  await world.start('serve');
  await settle(world);
  assert.equal(day.runs, runs + 1);
});

test('false in args leaves the argument out, true is the bare flag', async () => {
  const { world, day } = await serving({ 'new-tools': every({ args: { all: false, quick: true } }) });
  day.saves = true;
  await minutes(world, 5);
  assert.deepEqual(JSON.parse(world.files(folders(world)[0]!)['result.json']!).asked.args, { quick: true });
});
