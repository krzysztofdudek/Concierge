import type { Library } from '../../../src/scripts/ports/library.ts';
import { ownScripts } from '../../../src/shared/domain/config.ts';
import type { Computer } from '../computer.ts';

export function simulatedLibrary(computer: Computer, pid: number): Library {
  const read = (profile: string | null) => {
    const own = profile === null ? null : ownScripts(computer.config, profile);
    if (own !== null) return { folder: own, scripts: computer.scriptFolders.get(own) ?? new Map() };
    return { folder: (computer.config as { scripts?: string } | null)?.scripts ?? '/made-up/scripts', scripts: computer.scripts };
  };
  return {
    async list(profile, within) {
      await computer.gate(pid);
      const { folder, scripts } = read(profile);
      return { folder, scripts: [...scripts].filter(([, one]) => !within || !one.outside).sort(([a], [b]) => a.localeCompare(b)).map(([name, { about, writer }]) => ({ name, about, writes: !!writer })) };
    },
    async writer(script, profile) {
      await computer.gate(pid);
      const { folder, scripts } = read(profile);
      // A whole path is taken as it is, as on the disk.
      const at = script.startsWith('/') ? script : `${folder}/${script}`;
      const [within, name] = [at.slice(0, at.lastIndexOf('/')), at.slice(at.lastIndexOf('/') + 1)];
      const found = (within === folder ? scripts : computer.scriptFolders.get(within))?.get(name)?.writer;
      return found ? { writer: found, folder: at } : { missing: `${at}/write.mjs` };
    },
    async load(script, profile, within) {
      await computer.gate(pid);
      const { folder, scripts } = read(profile);
      const found = scripts.get(script);
      if (within && found?.outside) return { outside: `${folder}/${script}/script.mjs` };
      computer.loaded.push({ pid, script, outside: found?.outside ?? false });
      return found ? { run: (tools) => found.run(tools), folder: `${folder}/${script}` } : { missing: `${folder}/${script}/script.mjs` };
    },
  };
}
