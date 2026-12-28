import type { Library } from '../../../src/scripts/ports/library.ts';
import type { Computer } from '../computer.ts';

export const simulatedLibrary = (computer: Computer, pid: number): Library => ({
  async list() {
    await computer.gate(pid);
    return { folder: '/made-up/scripts', scripts: [...computer.scripts].sort(([a], [b]) => a.localeCompare(b)).map(([name, { about }]) => ({ name, about })) };
  },
  async load(script) {
    await computer.gate(pid);
    const found = computer.scripts.get(script);
    return found ? { run: (tools) => found.run(tools) } : { missing: `/made-up/scripts/${script}/script.mjs` };
  },
});
