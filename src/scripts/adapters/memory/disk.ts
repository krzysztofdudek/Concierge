import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { Memory } from '../../ports/memory.ts';

export function diskMemory(home: string): Memory {
  const folder = (profile: string) => join(home, 'data', 'local', 'memory', profile);
  // Two scripts of one name may lie in two folders.
  const file = (profile: string, script: string, part: string) =>
    join(folder(profile), `${basename(script).replace(/[^\w.-]+/g, '-').slice(0, 40)}-${createHash('sha256').update(script).digest('hex').slice(0, 16)}.${part}.json`);
  return {
    async read(profile, script, part) {
      try { return await readFile(file(profile, script, part), 'utf8'); } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw e;
      }
    },
    async write(profile, script, part, text) {
      await mkdir(folder(profile), { recursive: true, mode: 0o700 });
      const to = file(profile, script, part);
      await writeFile(`${to}.${process.pid}.tmp`, text, { mode: 0o600 });
      await rename(`${to}.${process.pid}.tmp`, to);
    },
    async forgetHeaders(profile) {
      let names: string[];
      try { names = await readdir(folder(profile)); } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return;
        throw e;
      }
      await Promise.all(names.filter((name) => name.endsWith('.headers.json')).map((name) => rm(join(folder(profile), name), { force: true })));
    },
    async drop(profile) {
      await rm(folder(profile), { recursive: true, force: true, maxRetries: 5 });
    },
  };
}
