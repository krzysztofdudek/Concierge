import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Memory } from '../../ports/memory.ts';

// Loading it says on stderr that it is experimental, which is no line for a person who runs a command.
function sqlite(): typeof import('node:sqlite') {
  const { emitWarning } = process;
  process.emitWarning = () => {};
  try { return process.getBuiltinModule('node:sqlite'); } finally { process.emitWarning = emitWarning; }
}

export function diskScheduleMemory(home: string): Memory {
  const folder = join(home, 'data', 'local', 'schedules');
  const file = join(folder, 'state.json');
  const read = () => {
    try { return readFileSync(file, 'utf8'); } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw e;
    }
  };
  /** Runs `work` with nobody in between. */
  function alone<T>(work: () => T): T {
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    // The system takes this lock back from a process that dies, so none is ever left behind.
    const lock = new (sqlite().DatabaseSync)(join(folder, 'state.lock'), { timeout: 10_000 });
    try {
      lock.exec('BEGIN EXCLUSIVE');
      return work();
    } finally {
      lock.close();
    }
  }
  return {
    async read() {
      return read();
    },
    async aside(broken) {
      return alone(() => {
        const text = read();
        if (text === null || !broken(text)) return null;
        let n = 1;
        while (existsSync(`${file}.broken-${n}`)) n++;
        const to = `${file}.broken-${n}`;
        renameSync(file, to);
        return to;
      });
    },
    async change(to) {
      alone(() => {
        writeFileSync(`${file}.${process.pid}.tmp`, to(read()), { mode: 0o600 });
        renameSync(`${file}.${process.pid}.tmp`, file);
      });
    },
  };
}
