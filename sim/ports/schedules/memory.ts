import type { Memory } from '../../../src/schedules/ports/memory.ts';
import type { Computer } from '../computer.ts';

export const simulatedScheduleMemory = (computer: Computer, pid: number): Memory => ({
  async read() {
    await computer.gate(pid);
    return computer.schedules;
  },
  async aside(broken) {
    await computer.gate(pid, 'note');
    const text = computer.schedules;
    if (text === null || !broken(text)) return null;
    computer.aside_notes.push(text);
    computer.schedules = null;
    return `${computer.home}/.oma/concierge/data/local/schedules/state.json.broken-${computer.aside_notes.length}`;
  },
  async change(to) {
    await computer.gate(pid, 'note');
    computer.schedules = to(computer.schedules);
    computer.touch();
  },
});
