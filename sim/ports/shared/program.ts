import type { Program } from '../../../src/shared/ports/program.ts';
import type { Computer } from '../computer.ts';

export const simulatedProgram = (computer: Computer, pid: number): Program => ({
  name: computer.called,
  places: { home: `${computer.home}/.oma/concierge`, user: computer.home },
  async settings() {
    await computer.gate(pid);
    return computer.broken === null ? { config: computer.config } : { broken: computer.broken };
  },
  async claim() {
    await computer.gate(pid);
    if (computer.serving !== null && computer.serving !== pid && !computer.dead.has(computer.serving)) return false;
    computer.serving = pid;
    return true;
  },
  async clean() {
    await computer.gate(pid);
    computer.note = null;
    for (const path of computer.results.keys()) if (path.startsWith(`${computer.home}/.oma/concierge/data/local/far/`)) computer.results.delete(path);
  },
  async scratch() {
    await computer.gate(pid, 'scratch');
    const path = `${computer.home}/.oma/concierge/data/local/far/ask-${++computer.scratched}`;
    computer.results.set(path, new Map());
    return {
      path,
      async files() {
        await computer.gate(pid);
        return [...(computer.results.get(path) ?? [])].sort(([a], [b]) => a.localeCompare(b)).map(([name, data]) => ({ name, data: typeof data === 'string' ? new TextEncoder().encode(data) : data }));
      },
      async remove() {
        await computer.gate(pid);
        computer.results.delete(path);
        computer.touch();
      },
    };
  },
  async note(computers) {
    await computer.gate(pid);
    computer.note = { pid, ...structuredClone(computers) };
  },
  async noted() {
    await computer.gate(pid);
    if (!computer.note || computer.dead.has(computer.note.pid)) return null;
    const { pid: _, ...rest } = computer.note;
    return structuredClone(rest);
  },
  async hear(name, at) {
    await computer.gate(pid);
    computer.heard = { name, at };
  },
  async lastHeard() {
    await computer.gate(pid);
    return computer.heard;
  },
  async tell(command) {
    await computer.gate(pid, 'tell');
    computer.told.push([...command]);
    // A second alarm may only follow where nobody noted the first.
    const name = command.at(-2);
    const state = JSON.parse(computer.schedules ?? '{"faults":[]}') as { faults: { id: string; alarmed: boolean }[] };
    if (state.faults.some((fault) => fault.id === name && fault.alarmed)) computer.wrongs.push(`a second alarm goes out for the fault of the schedule ${name}`);
    return computer.alarmEnds;
  },
  start(args, heard) {
    if (!computer.spawn) throw new Error('nothing starts commands on this computer');
    const child = computer.spawn(args, heard);
    computer.children.add(child);
    void child.done.then(() => computer.children.delete(child));
    return child;
  },
  async left() {
    await computer.gate(pid);
    return [...computer.children].filter((child) => !computer.dead.has(child.pid));
  },
});
