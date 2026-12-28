import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ownScripts, parseConfig } from '../../../shared/domain/config.ts';
import type { Library, Script } from '../../ports/library.ts';

export function diskLibrary(home: string): Library {
  async function folder(profile: string | null) {
    const file = join(home, 'config', 'config.json');
    const config = existsSync(file) ? parseConfig(await readFile(file, 'utf8'), file) as { scripts?: string } : null;
    const set = (profile === null ? null : ownScripts(config, profile)) ?? config?.scripts;
    return set ? resolve(set.replace(/^~(?=\/|$)/, homedir())) : join(home, 'data', 'scripts');
  }
  return {
    async list(profile) {
      const root = await folder(profile);
      const names = existsSync(root) ? (await readdir(root)).filter((name) => existsSync(join(root, name, 'script.mjs'))).sort() : [];
      const scripts = await Promise.all(names.map(async (name) => {
        const about = join(root, name, 'About.md');
        return { name, about: existsSync(about) ? await readFile(about, 'utf8') : null };
      }));
      return { folder: root, scripts };
    },
    async load(script, profile) {
      const at = isAbsolute(script) || script.includes(sep) ? resolve(script) : join(await folder(profile), script);
      const file = join(at, 'script.mjs');
      if (!existsSync(file)) return { missing: file };
      try {
        const run = (await import(pathToFileURL(file).href) as { default?: unknown }).default;
        return typeof run === 'function' ? { run: run as Script } : { broken: 'script.mjs has no default export that is a function' };
      } catch (e) {
        return { broken: (e as Error).message }; // a script of the person that does not load is told to them
      }
    },
  };
}
