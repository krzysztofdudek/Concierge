import { keepsWindow } from '../../../src/browser/domain/profile.ts';
import type { Profiles } from '../../../src/browser/ports/profiles.ts';
import type { Computer } from '../computer.ts';

export const simulatedProfiles = (computer: Computer, pid: number): Profiles => ({
  async list() {
    await computer.gate(pid);
    return [...computer.profiles.keys()].sort();
  },
  async add(name) {
    await computer.gate(pid, 'add');
    if (!computer.profiles.has(name)) computer.profiles.set(name, { cookies: new Map(), state: null });
    return null;
  },
  async mend() {
    await computer.gate(pid);
    return null;
  },
  async has(name) {
    await computer.gate(pid);
    return computer.profiles.has(name);
  },
  async keepsWindow(name) {
    await computer.gate(pid);
    return keepsWindow(computer.config, name);
  },
});
