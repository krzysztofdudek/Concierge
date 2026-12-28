// The queue is a folder: one ticket per place, named by the time it came, and `held`, the file of the one whose turn it is.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { link, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Clock } from '../../../shared/ports/clock.ts';
import type { Ticket } from '../../domain/profile.ts';
import type { Place, Queue, Waiting } from '../../ports/queue.ts';

const alive = (pid: number): boolean => {
  try { process.kill(pid, 0); return true; } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM'; // not ours to signal, yet there
  }
};

// When a process started. With its number this names one process, also after the computer started again.
export function startOf(pid: number): string | null {
  try {
    if (process.platform === 'linux') return readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ').pop()?.split(' ')[19] ?? null;
    return execFileSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', env: { TZ: 'UTC', LC_ALL: 'C' } }).trim();
  } catch {
    return null; // the process went while it was asked, or ps cannot say; either is handled by the caller
  }
}

const read = async (file: string): Promise<Ticket | null> => {
  try { return JSON.parse(await readFile(file, 'utf8')) as Ticket; } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
};

// Of this very process, so asked once for good.
let own: string | null | undefined;

export function diskQueue(home: string, clock: Clock, { onDead }: { onDead?: () => Promise<void> } = {}): Queue {
  const seen = new Set<string>();
  const files = new Set<string>();
  let seq = 0;
  const ownStart = () => (own === undefined ? (own = startOf(process.pid)) : own);
  const dirOf = (profile: string) => join(home, 'data', 'local', 'turns', profile);

  function lives(body: Ticket | null): boolean {
    if (!body || !alive(body.pid)) return false;
    if (!body.start) return true;
    if (body.pid === process.pid) return body.start === ownStart();
    const who = `${body.pid} ${body.start}`;
    if (seen.has(who)) return true;
    const now = startOf(body.pid);
    if (now === null) return true;
    if (now !== body.start) return false;
    seen.add(who);
    return true;
  }

  async function tickets(dir: string) {
    let names: string[];
    try { names = await readdir(dir); } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw e;
    }
    const out: (Ticket & { name: string })[] = [];
    for (const name of names.filter((n) => n.endsWith('.ticket')).sort()) {
      const body = await read(join(dir, name));
      if (body && lives(body)) out.push({ ...body, name });
      else if (body) await rm(join(dir, name), { force: true });
    }
    return out;
  }

  const holder = async (dir: string) => { const body = await read(join(dir, 'held')); return body && lives(body) ? body : null; };
  const waiting = ({ what, pid, since, tabs }: Ticket): Waiting => ({ what, pid, since, tabs: tabs === true });

  /** Of those who saw the same dead holder only one may clear it, or the second would remove what the first then made.
   *  The mark it takes for that is never removed; a mark left by one that died is passed to the next number. */
  async function claim(dir: string, ticket: string, dead: Ticket) {
    for (let n = 0; ; n++) {
      const mark = join(dir, `cleared-${dead.pid}-${dead.since}-${n}`);
      try { await link(ticket, mark); return true; } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return false;
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      }
      if (lives(await read(mark))) return false;
    }
  }

  return {
    async self() {
      return { pid: process.pid, start: ownStart() };
    },
    async lives(owner) {
      return lives({ ...owner, what: '', since: 0 });
    },
    async join(profile, what, tabs) {
      const dir = dirOf(profile);
      await mkdir(dir, { recursive: true, mode: 0o700 });
      const since = clock.now();
      const name = `${String(since).padStart(15, '0')}-${String(seq++).padStart(6, '0')}-${process.pid}.ticket`;
      const file = join(dir, name);
      await writeFile(`${file}.tmp`, JSON.stringify({ pid: process.pid, start: ownStart(), what, since, tabs } satisfies Ticket), { mode: 0o600 });
      await rename(`${file}.tmp`, file);
      files.add(file);
      const held = join(dir, 'held');
      let holds = false;

      const place: Place = {
        async state() {
          const queue = await tickets(dir);
          const other = await holder(dir);
          const ahead = other ?? queue.find((t) => t.name !== name);
          return { first: queue[0]?.name === name, held: other !== null, ahead: ahead ? waiting(ahead) : null, gone: !existsSync(file) };
        },
        async hold() {
          const before = await read(held);
          if (before) {
            if (lives(before)) return false;
            await onDead?.();
            if (!(await claim(dir, file, before))) return false;
            const now = await read(held);
            if (now && now.pid === before.pid && now.since === before.since) await rm(held, { force: true });
          }
          try { await link(file, held); } catch (e) {
            if (['EEXIST', 'ENOENT'].includes((e as NodeJS.ErrnoException).code ?? '')) return false;
            throw e;
          }
          holds = true;
          return true;
        },
        async others() {
          return (await tickets(dir)).filter((t) => t.name !== name).map(waiting);
        },
        async leave() {
          // Without its ticket the queue was deleted, and a `held` there now is another's.
          if (holds && existsSync(file)) await rm(held, { force: true });
          holds = false;
          await rm(file, { force: true });
          files.delete(file);
        },
      };
      return place;
    },
    async drop(profile) {
      await rm(dirOf(profile), { recursive: true, force: true, maxRetries: 5 });
    },
    async look(profile) {
      const has = await holder(dirOf(profile));
      const rest = (await tickets(dirOf(profile))).filter((t) => !has || t.pid !== has.pid || t.since !== has.since);
      return { holder: has ? waiting(has) : null, waiting: rest.map(waiting) };
    },
  };
}
