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
      return { folder, scripts: [...scripts].filter(([, one]) => !within || !one.outside).sort(([a], [b]) => a.localeCompare(b)).map(([name, { about }]) => ({ name, about })) };
    },
    async load(script, profile, within) {
      await computer.gate(pid);
      const { folder, scripts } = read(profile);
      const found = scripts.get(script);
      if (within && found?.outside) return { outside: `${folder}/${script}/script.mjs` };
      computer.loaded.push({ pid, script, outside: found?.outside ?? false });
      return found ? { run: (tools) => found.run(tools) } : { missing: `${folder}/${script}/script.mjs` };
    },
  };
}
