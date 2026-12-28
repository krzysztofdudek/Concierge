import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test, { after, before } from 'node:test';
import { serve } from '../../sim/server/server.ts';
import { village } from '../../sim/worlds/village.ts';
import { borrowedBrowsers, lives, personCloses, program, scratch, shipped } from '../driver/real.ts';

/** The status test holds what the program says to this one too. */
const released = () => (JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version;

const ends: (() => unknown)[] = [];
let home: string;
let server: Awaited<ReturnType<typeof serve>>;

const concierge = (...args: string[]) => program([shipped, ...args], { CONCIERGE_HOME: home, CONCIERGE_BROWSERS: borrowedBrowsers() });
const at = (path: string) => `${server.origin}${path}`;
const browser = () => (JSON.parse(readFileSync(join(home, 'data', 'local', 'profiles', 'p', 'concierge.json'), 'utf8')) as { pid: number }).pid;

before(async () => {
  home = scratch({ after: (end) => ends.push(end) });
  server = await serve(village);
  ends.push(() => server.close());
  assert.equal(await concierge('profiles', 'add', 'p').done, 0);
});

after(async () => {
  // Only when a test failed before the last one forgot the profile, or its browser would stay.
  if (existsSync(join(home, 'data', 'local', 'profiles', 'p'))) await concierge('close', 'p').done;
  for (const end of ends.reverse()) await end();
});

test('real program: every plugin manifest carries the version of package.json', () => {
  for (const file of ['plugin.json', '.antigravity-plugin/plugin.json', '.claude-plugin/plugin.json', '.codex-plugin/plugin.json', '.cursor-plugin/plugin.json', '.github/plugin/marketplace.json']) {
    const manifest = JSON.parse(readFileSync(file, 'utf8')) as { version?: string; plugins?: { version: string }[] };
    assert.equal(manifest.version ?? manifest.plugins?.[0]?.version, released(), file);
  }
});

test('real program: help comes whole through a pipe and ends with 0', async () => {
  const help = concierge('help');
  assert.equal(await help.done, 0);
  assert.match(help.out(), /sign-in \[<profile>\]/);
});

test('real program: two commands at once use one browser, which outlives them', async () => {
  const two = [concierge('look', 'p', at('/')), concierge('look', 'p', at('/'))];
  for (const one of two) assert.equal(await one.done, 0, one.err());
  const pid = browser();
  // The next one names no profile. A home of its own with one card, so that the cards of this computer are not read.
  const person = scratch({ after: (end) => ends.push(end) });
  mkdirSync(join(person, '.oma', 'areas'), { recursive: true });
  writeFileSync(join(person, '.oma', 'areas', 'p.json'), JSON.stringify({ area: 1, name: 'P', recognise: { folders: [process.cwd()] } }));
  const next = program([shipped, 'look', at('/')], { HOME: person, CONCIERGE_HOME: home, CONCIERGE_BROWSERS: borrowedBrowsers() });
  assert.equal(await next.done, 0, next.err());
  assert.match(next.err(), /profile: p \(the area of this folder\)/);
  assert.match(next.out(), /Open on Tuesdays/);
  assert.equal(browser(), pid);
});

test('real program: a script runs in the browser and saves what it got', async () => {
  const folder = join(home, 'data', 'scripts', 'tools');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'script.mjs'), `export default async ({ page, call, save, args }) => {
  await page.goto(args.site + '/tools');
  await page.waitForLoadState('load');
  save('tools.json', (await call('/api/tools?page=1', { like: '/api/tools' })).json().tools);
};\n`);
  writeFileSync(join(folder, 'About.md'), '# tools\n\n**Does:** lists the tools.\n\n**Page:** https://a.example/tools\n');
  const ran = concierge('run', 'p', 'tools', '--site', server.origin, '--out', join(home, 'out'));
  assert.equal(await ran.done, 0, ran.err());
  assert.match(readFileSync(join(home, 'out', 'tools.json'), 'utf8'), /ladder/);
});

for (const [signal, code, what] of [['SIGINT', 130, 'Ctrl-C'], ['SIGTERM', 143, 'a request to end']] as const) {
  test(`real program: ${what} ends a command with ${code} and gives the browser back`, async () => {
    const folder = join(home, 'data', 'scripts', 'forever');
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'script.mjs'), "export default async ({ log }) => { log('inside'); await new Promise(() => {}); };\n");
    const running = concierge('run', 'p', 'forever', '--out', join(home, 'forever'));
    await running.says(/inside/);
    running.kill(signal);
    assert.equal(await running.done, code, running.err());
    // Read as the queue writes it: `turns` would be a program more for each signal.
    assert.deepEqual(readdirSync(join(home, 'data', 'local', 'turns', 'p')).filter((name) => name === 'held' || name.endsWith('.ticket')), []);
  });
}

// `serve` needs no browser to stand and wait, so a hang-up is shown on it.
test('real program: a hang-up stops `serve` in order, as a request to end does', async () => {
  const serving = concierge('serve');
  await serving.says(/names no computer/);
  serving.kill('SIGHUP');
  assert.equal(await serving.done, 0, serving.err());
});

test('real program: a browser killed under a script that waits on its own ends the run with 1 and its result', async () => {
  const running = concierge('run', 'p', 'forever', '--out', join(home, 'killed'));
  await running.says(/inside/);
  process.kill(browser(), 'SIGKILL');
  assert.equal(await running.done, 1, running.err());
  assert.match(running.err(), /concierge: the tab of the script is gone/);
  assert.doesNotMatch(running.err(), /Warning/);
  assert.match(readFileSync(join(home, 'killed', 'result.json'), 'utf8'), /tab of the script is gone/);
});

test('real program: status sees the browser that runs, and forget ends it and deletes the profile', async () => {
  // The last to use the profile of the tests before.
  assert.equal(await concierge('look', 'p', at('/')).done, 0);
  const pid = browser();
  const status = concierge('status');
  assert.equal(await status.done, 3, status.out());
  assert.ok(status.out().startsWith(`concierge ${released()} waits for you: nobody has signed in yet`), status.out());
  const forgot = concierge('forget', 'p', '--yes');
  assert.equal(await forgot.done, 0, forgot.err());
  assert.deepEqual([lives(pid), readdirSync(join(home, 'data', 'local', 'profiles')), existsSync(join(home, 'data', 'local', 'turns', 'p'))], [false, [], false]);
});

// Windows open only where somebody says the screen is nobody's: never by DISPLAY alone, which a desktop has too.
const NO_SCREEN = process.env.CONCIERGE_VIRTUAL_SCREEN ? false : 'no virtual screen';

test('real program: a profile with a window keeps one browser from command to command, and its sign-in after the person closes the window', { skip: NO_SCREEN }, async () => {
  assert.equal(await concierge('profiles', 'add', 'w').done, 0);
  mkdirSync(join(home, 'config'), { recursive: true });
  writeFileSync(join(home, 'config', 'config.json'), JSON.stringify({ profiles: { w: { window: true } } }));
  const written = () => (JSON.parse(readFileSync(join(home, 'data', 'local', 'profiles', 'w', 'concierge.json'), 'utf8')) as { pid: number }).pid;
  const folder = join(home, 'data', 'scripts', 'enter');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'script.mjs'), `export default async ({ page, args }) => {
  await page.goto(args.site + '/sign-in');
  await page.locator('#email').fill('${village.site.account.email}');
  await page.locator('#password').fill('${village.site.account.password}');
  await page.locator('input[type=submit]').click();
  await page.waitForURL(args.site + '/');
};\n`);
  const entered = concierge('run', 'w', 'enter', '--site', server.origin, '--out', join(home, 'enter'));
  assert.equal(await entered.done, 0, entered.err());
  const pid = written();
  for (let again = 0; again < 3; again++) {
    const looked = concierge('look', 'w', at('/loans'));
    assert.equal(await looked.done, 0, looked.err());
    assert.equal(written(), pid);
  }
  const signing = concierge('sign-in', 'w', at('/'));
  await signing.says(/window of "w" is open/);
  await personCloses(join(home, 'data', 'local', 'profiles', 'w'));
  assert.equal(await signing.done, 0, signing.err());
  const after = concierge('look', 'w', at('/loans'));
  assert.equal(await after.done, 0, after.err());
  assert.match(after.out(), /A ladder, until Friday/);
  assert.equal(await concierge('close', 'w').done, 0);
});

test('real demo: its one line is enough, it has signed itself in without a window, and it leaves neither browser nor home behind', async (t) => {
  // Empty, so that only what the demo puts into its home can give a command its browser.
  const demo = program(['sim/main.ts', 'demo'], { CONCIERGE_BROWSERS: '' });
  // Also when the test fails: a demo that is told to end takes its browser with it, a killed one cannot.
  t.after(async () => { demo.kill('SIGTERM'); await demo.done; });
  await demo.says(/Ctrl-C ends the demo/);
  const [, own = ''] = /CONCIERGE_HOME='([^']+)'/.exec(demo.out()) ?? [];
  const [, origin = ''] = /served at (\S+);/.exec(demo.out()) ?? [];
  const looked = program([shipped, 'look', 'demo', `${origin}/`], { CONCIERGE_HOME: own, CONCIERGE_BROWSERS: '' });
  assert.equal(await looked.done, 0, looked.err());
  assert.doesNotMatch(looked.err(), /fetching Chromium/);
  assert.doesNotMatch(demo.out(), /CONCIERGE_BROWSERS/);
  assert.match(demo.out(), /sign-in` opens a window/);
  assert.doesNotMatch(demo.out(), /node bin\/concierge\.mjs sign-in/);
  const status = program([shipped, 'status'], { CONCIERGE_HOME: own, CONCIERGE_BROWSERS: '' });
  assert.equal(await status.done, 0, status.out());
  assert.match(status.out(), /works: 1 profile: demo \(signed in once, its browser runs\)/);
  const loans = program([shipped, 'look', 'demo', `${origin}/loans`], { CONCIERGE_HOME: own, CONCIERGE_BROWSERS: '' });
  assert.equal(await loans.done, 0, loans.err());
  assert.match(loans.out(), /A ladder, until Friday/);
  const { pid } = JSON.parse(readFileSync(join(own, 'data', 'local', 'profiles', 'demo', 'concierge.json'), 'utf8')) as { pid: number };
  demo.kill('SIGINT');
  assert.equal(await demo.done, 0, demo.err());
  assert.deepEqual([lives(pid), existsSync(own)], [false, false]);
});
