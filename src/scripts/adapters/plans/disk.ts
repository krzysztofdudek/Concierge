import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Plans } from '../../ports/plans.ts';

const gone = (e: unknown) => ['ENOENT', 'ENOTDIR', 'EISDIR', 'EACCES'].includes((e as NodeJS.ErrnoException).code ?? '');

export const diskPlans = (): Plans => ({
  async save(folder, text) {
    try { await writeFile(join(folder, 'plan.json'), text, { flag: 'wx', mode: 0o600 }); return true; } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'EEXIST') return false;
      throw e;
    }
  },
  async load(folder) {
    const at = resolve(folder);
    try { return { folder: at, text: await readFile(join(at, 'plan.json'), 'utf8'), used: existsSync(join(at, 'plan.used')) }; } catch (e) {
      if (gone(e)) return null;
      throw e;
    }
  },
  async use(folder) {
    // Made only when it is not there yet.
    try { await writeFile(join(folder, 'plan.used'), '', { flag: 'wx', mode: 0o600 }); return true; } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'EEXIST') return false;
      throw e;
    }
  },
  async file(from, path) {
    const at = resolve(from, path);
    try {
      const bytes = await readFile(at);
      return { path: at, bytes, sha256: createHash('sha256').update(bytes).digest('hex') };
    } catch (e) {
      if (gone(e)) return null;
      throw e;
    }
  },
});
