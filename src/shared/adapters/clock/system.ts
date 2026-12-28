import type { Clock } from '../../ports/clock.ts';

export const systemClock = (everyMs = 100): Clock => ({
  now: () => Date.now(),
  async wait(condition, until) {
    for (;;) {
      if (await condition()) return true;
      if (Date.now() >= until) return false;
      await new Promise((done) => setTimeout(done, Math.max(0, Math.min(everyMs, until - Date.now()))));
    }
  },
});
