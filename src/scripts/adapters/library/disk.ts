import { existsSync } from 'node:fs';
import { readdir, readFile, realpath } from 'node:fs/promises';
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
  const lies = async (file: string, root: string) => (await realpath(file)).startsWith(`${await realpath(root)}${sep}`);
  const folderOf = async (script: string, profile: string) => (isAbsolute(script) || script.includes(sep) ? resolve(script) : join(await folder(profile), script));
  return {
    async writer(script, profile) {
      const at = await folderOf(script, profile);
      const file = join(at, 'write.mjs');
      if (!existsSync(file)) return { missing: file };
      try {
        const { plan, change } = await import(pathToFileURL(file).href) as { plan?: unknown; change?: unknown };
        return typeof plan === 'function' && typeof change === 'function' ? { writer: { plan: plan as Script, change: change as Script }, folder: at } : { broken: 'write.mjs has to export two functions, plan and change' };
      } catch (e) {
        return { broken: (e as Error).message }; // a script of the person that does not load is told to them
      }
    },
    async list(profile, within) {
      const root = await folder(profile);
      const found = existsSync(root) ? (await readdir(root)).filter((name) => existsSync(join(root, name, 'script.mjs'))).sort() : [];
      const inside = async (name: string) => !within || (await lies(join(root, name, 'script.mjs'), root));
      const names = (await Promise.all(found.map(async (name) => ((await inside(name)) ? [name] : [])))).flat();
      const scripts = await Promise.all(names.map(async (name) => {
        const about = join(root, name, 'About.md');
        return { name, about: existsSync(about) && (!within || (await lies(about, root))) ? await readFile(about, 'utf8') : null, writes: existsSync(join(root, name, 'write.mjs')) };
      }));
      return { folder: root, scripts };
    },
    async load(script, profile, within) {
      const root = await folder(profile);
      const at = await folderOf(script, profile);
      const file = join(at, 'script.mjs');
      if (!existsSync(file)) return { missing: file };
      if (within && !(await lies(file, root))) return { outside: file };
      try {
        const run = (await import(pathToFileURL(file).href) as { default?: unknown }).default;
        return typeof run === 'function' ? { run: run as Script, folder: at } : { broken: 'script.mjs has no default export that is a function' };
      } catch (e) {
        return { broken: (e as Error).message }; // a script of the person that does not load is told to them
      }
    },
  };
}
