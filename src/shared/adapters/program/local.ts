import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { carried, unmarked } from '../../../shared/domain/environment.ts';
import type { Clock } from '../../../shared/ports/clock.ts';
import type { Noted, Program, Running } from '../../ports/program.ts';

export type LocalOptions = {
  home: string;
  user: string;
  /** What starts the shipped program: an executable and what goes before the arguments of a command. */
  command: readonly [string, ...string[]];
  clock: Clock;
  env: NodeJS.ProcessEnv;
  /** When a process started, as the queue knows it; null when it is gone or cannot be told. */
  startOf(pid: number): string | null;
};

// Loading it says on stderr that it is experimental, which is no line for a person who runs a command.
function sqlite(): typeof import('node:sqlite') {
  const { emitWarning } = process;
  process.emitWarning = () => {};
  try { return process.getBuiltinModule('node:sqlite'); } finally { process.emitWarning = emitWarning; }
}

export function localProgram({ home, user, command: [executable, ...before], clock, env, startOf }: LocalOptions): Program {
  const local = join(home, 'data', 'local');
  const far = join(local, 'far');
  const served = join(far, 'serve.json');
  const heardFrom = join(local, 'heard.json');
  const keep = (file: string, value: object) => {
    mkdirSync(join(file, '..'), { recursive: true, mode: 0o700 });
    writeFileSync(`${file}.${process.pid}.tmp`, JSON.stringify(value), { mode: 0o600 });
    renameSync(`${file}.${process.pid}.tmp`, file);
  };
  /** Null for a file that is not there, or is half. */
  const kept = <T>(file: string): T | null => {
    try { return JSON.parse(readFileSync(file, 'utf8')) as T; } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT' || e instanceof SyntaxError) return null;
      throw e;
    }
  };
  const config = join(home, 'config', 'config.json');
  /** One file for each command that runs, named by its process id, with its start. */
  const started = join(local, 'started');

  const signal = (pid: number, start: string, how: NodeJS.Signals) => {
    if (startOf(pid) !== start) return;
    try { process.kill(pid, how); } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ESRCH') throw e;
    }
  };
  const gone = (pid: number, start: string) => {
    try { process.kill(pid, 0); } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ESRCH') return true;
      throw e;
    }
    const now = startOf(pid);
    return now !== null && now !== start;
  };
  let lock: InstanceType<typeof import('node:sqlite').DatabaseSync> | null = null;

  return {
    name: hostname().replace(/\.local$/, ''),
    places: { home, user },
    async settings() {
      if (!existsSync(config)) return { config: null };
      try { return { config: JSON.parse(readFileSync(config, 'utf8')) as unknown }; } catch (e) {
        if (e instanceof SyntaxError) return { broken: `${config} is not valid JSON` };
        const { code } = e as NodeJS.ErrnoException;
        if (!code) throw e;
        return { broken: `${config} cannot be read (${code})` };
      }
    },
    async claim() {
      mkdirSync(local, { recursive: true, mode: 0o700 });
      // The system takes this lock back from a process that dies, so none is ever left behind.
      const db = new (sqlite().DatabaseSync)(join(local, 'serve.lock'), { timeout: 0 });
      try { db.exec('BEGIN EXCLUSIVE'); } catch (e) {
        db.close();
        if (/locked|busy/.test((e as Error).message)) return false;
        throw e;
      }
      lock = db;
      return lock.isOpen;
    },
    async clean() {
      rmSync(far, { recursive: true, force: true });
    },
    async scratch() {
      mkdirSync(far, { recursive: true, mode: 0o700 });
      const path = mkdtempSync(join(far, 'ask-'));
      return {
        path,
        async files() {
          const names = existsSync(path) ? readdirSync(path).filter((name) => statSync(join(path, name), { throwIfNoEntry: false })?.isFile()).sort() : [];
          return Promise.all(names.map(async (name) => ({ name, data: await readFile(join(path, name)) })));
        },
        async remove() {
          rmSync(path, { recursive: true, force: true, maxRetries: 5 });
        },
      };
    },
    async note(computers) {
      keep(served, { pid: process.pid, start: startOf(process.pid), ...computers });
    },
    async noted() {
      const note = kept<{ pid: number; start: string } & Partial<Noted>>(served);
      // A `serve` of an older version writes only who is connected.
      return note && startOf(note.pid) === note.start ? { connected: note.connected ?? [], off: note.off ?? [], needsThere: note.needsThere ?? [] } : null;
    },
    async hear(name, at) {
      keep(heardFrom, { name, at });
    },
    async lastHeard() {
      return kept<{ name: string; at: number }>(heardFrom);
    },
    async left() {
      if (!existsSync(started)) return [];
      return readdirSync(started).flatMap((name): Running[] => {
        const pid = Number(name);
        const file = join(started, name);
        const start = readFileSync(file, 'utf8');
        if (!pid || !start || gone(pid, start)) {
          rmSync(file, { force: true });
          return [];
        }
        return [{
          done: clock.wait(() => gone(pid, start), Infinity).then(() => { rmSync(file, { force: true }); return 143; }),
          stop: () => signal(pid, start, 'SIGTERM'),
          kill: () => signal(pid, start, 'SIGKILL'),
        }];
      });
    },
    tell([executable = '', ...args]) {
      // Its own group and no pipe of ours: ending `serve` leaves it running.
      const child = spawn(executable, args, { detached: true, stdio: 'ignore', env: unmarked(env) });
      child.unref();
      return new Promise<number>((ended) => {
        child.on('exit', (code) => ended(code ?? 1));
        child.on('error', () => ended(127));
      });
    },
    start(args, heard) {
      const child = spawn(executable, [...before, ...args], { stdio: ['pipe', 'pipe', 'pipe'], env: carried(env, process.platform === 'linux', ['CONCIERGE_HOME', 'CONCIERGE_BROWSERS']) });
      const start = child.pid ? startOf(child.pid) : null;
      const record = join(started, String(child.pid));
      if (start) {
        mkdirSync(started, { recursive: true, mode: 0o700 });
        writeFileSync(record, start, { mode: 0o600 });
      }
      const hear = (to: 'out' | 'err') => {
        let rest = '';
        (to === 'out' ? child.stdout : child.stderr).setEncoding('utf8')
          .on('data', (part: string) => {
            const lines = (rest + part).split('\n');
            rest = lines.pop()!;
            for (const line of lines) heard(to, line);
          })
          .on('end', () => { if (rest) heard(to, rest); });
      };
      hear('out');
      hear('err');
      const done = new Promise<number>((ended) => {
        child.on('close', (code, signal) => {
          rmSync(record, { force: true });
          ended(code ?? (signal === 'SIGINT' ? 130 : 143));
        });
        child.on('error', (e) => { heard('err', `concierge: the command did not start: ${e.message}`); ended(1); });
      });
      return { done, stop: () => void child.kill('SIGTERM'), kill: () => void child.kill('SIGKILL') };
    },
  };
}
