import type { Memory } from '../../../src/scripts/ports/memory.ts';
import type { Computer } from '../computer.ts';

export const simulatedMemory = (computer: Computer, pid: number): Memory => ({
  async read(profile, script, part) {
    await computer.gate(pid);
    return computer.memory.get(profile)?.get(`${script}\n${part}`) ?? null;
  },
  async write(profile, script, part, text) {
    await computer.gate(pid, 'remember');
    const own = computer.memory.get(profile) ?? computer.memory.set(profile, new Map()).get(profile)!;
    own.set(`${script}\n${part}`, text);
  },
  async forgetHeaders(profile) {
    await computer.gate(pid);
    const own = computer.memory.get(profile);
    for (const key of own?.keys() ?? []) if (key.endsWith('\nheaders')) own!.delete(key);
  },
  async drop(profile) {
    await computer.gate(pid);
    computer.memory.delete(profile);
  },
});
