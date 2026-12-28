import { mkdir, writeFile } from 'node:fs/promises';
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

export const diskResults = (home: string, clock: Clock): Results => ({
  async folder(label, out) {
    const now = clock.now();
    const stamp = new Date(now - new Date(now).getTimezoneOffset() * 60_000).toISOString().replace('T', ' ').slice(0, 19).replaceAll(':', '.');
    const all = join(home, 'data', 'results');
    const path = out ? resolve(out) : await unused(join(all, `${stamp} ${folderLabel(label)}`), all);
    await mkdir(path, { recursive: true, mode: 0o700 });
    return {
      path,
      async write(name, data) {
        if (!isPlainName(name)) throw fault(`"${name}" is not a plain file name`);
        const file = join(path, name);
        await writeFile(file, data, { mode: 0o600 });
        return file;
      },
    };
  },
});
