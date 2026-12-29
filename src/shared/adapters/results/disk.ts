import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fault } from '../../domain/fault.ts';
import { folderLabel, isPlainName } from '../../domain/names.ts';
import type { Clock } from '../../ports/clock.ts';
import type { Results } from '../../ports/results.ts';

/** Makes the folder, so that two commands of the same second cannot both take it. */
async function unused(wanted: string, all: string): Promise<string> {
  await mkdir(all, { recursive: true, mode: 0o700 });
  for (let n = 1; ; n++) {
    const path = n === 1 ? wanted : `${wanted} ${n}`;
    try { await mkdir(path, { mode: 0o700 }); return path; } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    }
  }
}

let written = 0;

export const diskResults = (home: string, clock: Clock): Results => ({
  async folder(label, out) {
    const now = clock.now();
    const stamp = new Date(now - new Date(now).getTimezoneOffset() * 60_000).toISOString().replace('T', ' ').slice(0, 19).replaceAll(':', '.');
    const all = join(home, 'data', 'results');
    const path = out ? resolve(out) : await unused(join(all, `${stamp} ${folderLabel(label)}`), all);
    await mkdir(path, { recursive: true, mode: 0o700 });
    const wrote = new Set<string>();
    return {
      path,
      async write(name, data) {
        if (!isPlainName(name)) throw fault(`"${name}" is not a plain file name`);
        const file = join(path, name);
        // Aside and renamed, so that a command that is killed or a disk that is full never leaves half of a file.
        const aside = `${file}.${process.pid}.${written++}.tmp`;
        try {
          await writeFile(aside, data, { mode: 0o600 });
          await rename(aside, file);
        } catch (e) {
          await rm(aside, { force: true });
          throw e;
        }
        wrote.add(file);
        return file;
      },
      async names() {
        return (await readdir(path)).sort();
      },
      async read(name) {
        if (!isPlainName(name)) throw fault(`"${name}" is not a plain file name`);
        try { return await readFile(join(path, name), 'utf8'); } catch (e) {
          if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
          throw e;
        }
      },
      async takeBack() {
        for (const file of wrote) await rm(file, { force: true });
        wrote.clear();
      },
      async remove() {
        await rm(path, { recursive: true, force: true, maxRetries: 5 });
      },
    };
  },
});
