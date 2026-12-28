import type { Clock } from '../../../src/shared/ports/clock.ts';
import type { Computer } from '../computer.ts';

/** The calendar stands until a move changes it. Whoever waits looks again when something changes. */
export const simulatedClock = (computer: Computer, pid: number): Clock => ({
  now: () => computer.now,
  async wait(condition, until) {
    try {
      for (;;) {
        await computer.gate(pid);
        const seen = computer.version();
        if (await condition()) return true;
        if (computer.now >= until) return false;
        if ('nap' in condition) computer.sleep(pid, until);
        if (computer.version() === seen) await computer.changed();
      }
    } finally {
      computer.sleepers.delete(pid);
    }
  },
});
