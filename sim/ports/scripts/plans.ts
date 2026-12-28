import type { Plans } from '../../../src/scripts/ports/plans.ts';
import type { Computer } from '../computer.ts';

// A made-up hash: as long as a real one, and another for other bytes.
const hash = (bytes: Uint8Array) => {
  let at = 2166136261;
  for (const byte of bytes) at = Math.imul(at ^ byte, 16777619) >>> 0;
  return at.toString(16).padStart(8, '0').repeat(8);
};

export const simulatedPlans = (computer: Computer, pid: number): Plans => ({
  async save(folder, text) {
    await computer.gate(pid, 'write');
    const files = computer.results.get(folder) ?? computer.results.set(folder, new Map()).get(folder)!;
    if (files.has('plan.json')) return false;
    files.set('plan.json', text);
    return true;
  },
  async load(folder) {
    await computer.gate(pid);
    const files = computer.results.get(folder);
    const text = files?.get('plan.json');
    return typeof text === 'string' ? { folder, text, used: files!.has('plan.used') } : null;
  },
  async use(folder) {
    await computer.gate(pid, 'use');
    const files = computer.results.get(folder)!;
    if (files.has('plan.used')) return false;
    files.set('plan.used', '');
    return true;
  },
  async file(from, path) {
    await computer.gate(pid);
    const at = path.startsWith('/') ? path : `${from}/${path.replace(/^\.\//, '')}`;
    const bytes = computer.files.get(at);
    return bytes === undefined ? null : { path: at, bytes: new TextEncoder().encode(bytes), sha256: hash(new TextEncoder().encode(bytes)) };
  },
});
