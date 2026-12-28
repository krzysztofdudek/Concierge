// Ends what a test run or the demo leaves behind, however it went, SIGKILL included.
//   node test/tools/leftovers.mjs <folder>   stands by until its input closes, which happens when whoever holds it is gone
// Then it ends every browser whose profile lies under the folder, and every program written into <folder>/started as
// "<process id> <time it was written>", and removes the folder. It never goes by the name of a program.
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync, realpathSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** `ps` names a start to the second only. */
const SECOND_MS = 1000;

function left(folder) {
  let written = '';
  try { written = readFileSync(join(folder, 'started'), 'utf8'); } catch { /* nothing was written down */ }
  const started = new Map(written.split('\n').filter(Boolean).map((line) => line.split(' ').map(Number)));
  return execFileSync('ps', ['-axww', '-o', 'pid=,lstart=,command='], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { PATH: process.env.PATH, TZ: 'UTC', LC_ALL: 'C' } }).split('\n').flatMap((line) => {
    const [, pid, start, command] = /^\s*(\d+) +(\w{3} +\w{3} +\d+ [\d:]+ \d{4}) +(.*)$/.exec(line) ?? [];
    if (!pid) return [];
    const at = started.get(Number(pid));
    // A number that was given out again belongs to a process that started later.
    const ours = command.includes(`--user-data-dir=${folder}/`) || (at !== undefined && Date.parse(`${start} UTC`) <= at + SECOND_MS);
    return ours ? [Number(pid)] : [];
  });
}

async function sweep(folder) {
  // Again, because what was being started may only now be there.
  for (let pass = 0, found = left(folder); found.length && pass < 100; pass++, found = left(folder)) {
    for (const pid of found) {
      try { process.kill(pid, 'SIGKILL'); } catch { /* it went by itself */ }
    }
    await new Promise((done) => setTimeout(done, 100));
  }
  rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
}

/** Starts one for this process, in a session of its own, so that whatever ends this one and its group leaves it standing. */
export function guard(folder) {
  const watcher = spawn(process.execPath, [fileURLToPath(import.meta.url), folder], { detached: true, stdio: ['pipe', 'ignore', 'ignore'], env: { ...process.env, NODE_OPTIONS: '', WATCHED: '' } });
  watcher.unref();
  watcher.stdin.unref();
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.stdin.resume().on('end', () => void sweep(process.argv[2]));
}
