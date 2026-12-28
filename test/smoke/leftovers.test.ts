import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { lives, looked, neverReady, program, scratch } from '../driver/real.ts';

// Stands for a test run: a stand-in for a browser with its profile below the run's folder, started as the product starts one,
// and a program that it writes down.
const RUN = (tool: string, place: string, chromium: string) => `
const { spawn } = await import('node:child_process');
const { appendFileSync, writeFileSync } = await import('node:fs');
(await import(${JSON.stringify(tool)})).guard(${JSON.stringify(place)});
const begin = (args) => { const child = spawn(process.execPath, [${JSON.stringify(chromium)}, ...args], { detached: true, stdio: 'ignore' }); child.unref(); return child.pid; };
const browser = begin(['--user-data-dir=' + ${JSON.stringify(place)} + '/place/data/local/profiles/p']);
const written = begin([]);
appendFileSync(${JSON.stringify(place)} + '/started', written + ' ' + Date.now() + '\\n');
console.log('started ' + browser + ' ' + written);
process.stdin.resume();`;

test('real run: killed with SIGKILL in the middle, it leaves neither a browser nor a program nor its folder behind', async (t) => {
  const outside = scratch(t);
  const place = scratch(t);
  const run = program(['--input-type=module', '-e', RUN(pathToFileURL('test/tools/leftovers.mjs').href, place, neverReady(outside))]);
  t.after(() => run.kill('SIGKILL'));
  await run.says(/started \d+ \d+/);
  const pids = /started (\d+) (\d+)/.exec(run.out())!.slice(1).map(Number);
  assert.deepEqual(pids.map(lives), [true, true]);
  assert.ok(existsSync(join(outside, 'chromium.cjs')) && readFileSync(join(place, 'started'), 'utf8'));
  run.kill('SIGKILL');
  await looked(() => !pids.some(lives) && !existsSync(place), 'all of it gone');
});
