import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test, { after, before } from 'node:test';
import { serve } from '../../sim/server/server.ts';
import { village } from '../../sim/worlds/village.ts';
import { borrowedBrowsers, lives, program, scratch, shipped } from '../driver/real.ts';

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
  await concierge('close', 'p').done;
  for (const end of ends.reverse()) await end();
});

test('real program: help comes whole through a pipe and ends with 0', async () => {
  const help = concierge('help');
  assert.equal(await help.done, 0);
  assert.match(help.out(), /sign-in <profile>/);
});

test('real program: two commands at once use one browser, which outlives them', async () => {
  const two = [concierge('look', 'p', at('/')), concierge('look', 'p', at('/'))];
  for (const one of two) assert.equal(await one.done, 0, one.err());
  const pid = browser();
  const next = concierge('look', 'p', at('/'));
  assert.equal(await next.done, 0, next.err());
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
    const turns = concierge('turns', 'p');
    assert.equal(await turns.done, 0, turns.err());
    assert.match(turns.out(), /the browser is free/);
  });
}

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
  const loans = program([shipped, 'look', 'demo', `${origin}/loans`], { CONCIERGE_HOME: own, CONCIERGE_BROWSERS: '' });
  assert.equal(await loans.done, 0, loans.err());
  assert.match(loans.out(), /A ladder, until Friday/);
  const { pid } = JSON.parse(readFileSync(join(own, 'data', 'local', 'profiles', 'demo', 'concierge.json'), 'utf8')) as { pid: number };
  demo.kill('SIGINT');
  assert.equal(await demo.done, 0, demo.err());
  assert.deepEqual([lives(pid), existsSync(own)], [false, false]);
});
