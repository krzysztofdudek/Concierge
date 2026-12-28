import { refuse, type Refusal } from '../../shared/domain/refusal.ts';
import { safe, safeUrl, sitesOnly, type Safe } from '../../shared/domain/secrets.ts';
import type { Clock } from '../../shared/ports/clock.ts';
import { refused } from '../domain/answer.ts';
import { LONGEST_WAIT_MS, nap, pauseOf, RETRIES, retryMs, saysWait } from '../domain/pace.ts';

export type Said = { status: number; retryAfter: string | null };

export type Pace = {
  /**
   * Asks one site one thing at a time, and again when the site says to wait. `send` runs once for each question and
   * may throw to keep it from going out. A refusal comes back when the site will not have it.
   */
  ask<T>(address: string, pause: unknown, send: () => Promise<T>, said: (answer: T) => Said | null, once?: boolean): Promise<T | { no: Refusal }>;
  /** How often a site said to wait. */
  waited(): number;
  /** Whatever still waits asks nothing more. */
  close(): void;
};

export function makePace(clock: Clock, say: (line: Safe) => void): Pace {
  const lanes = new Map<string, { last: Promise<void>; answered: number; notBefore: number }>();
  let waited = 0;
  let over = false;
  const until = async (moment: number) => {
    if (clock.now() < moment) await clock.wait(nap(() => over), moment);
    // Never settles: nobody waits for what was asked after the end, and nothing of it keeps the program running.
    if (over) await new Promise<never>(() => {});
  };

  return {
    async ask(address, pause, send, said, once) {
      const site = new URL(address).origin;
      const lane = lanes.get(site) ?? lanes.set(site, { last: Promise.resolve(), answered: Number.NEGATIVE_INFINITY, notBefore: 0 }).get(site)!;
      const before = lane.last;
      const mine = Promise.withResolvers<void>();
      lane.last = mine.promise;
      await before;
      try {
        for (let again = 0; ; again++) {
          await until(Math.max(lane.answered + pauseOf(pause), lane.notBefore));
          const answer = await send();
          lane.answered = clock.now();
          const heard = said(answer);
          if (!heard || !saysWait(heard.status)) return answer;
          // A change may have arrived all the same, so it is not sent again.
          if (once) return { no: refused(`${heard.status}, and a change is not sent a second time`, address) };
          const ms = retryMs(heard.retryAfter, clock.now());
          lane.notBefore = clock.now() + ms;
          if (ms > LONGEST_WAIT_MS) {
            const minutes = Math.ceil(ms / 60_000);
            return { no: { ...refuse('refused', safe`the page asks to wait ${minutes} minutes (${heard.status}): ${safeUrl(address)}. Stopped: coming back sooner would make it worse.`), hushed: safe`the page asks to wait ${minutes} minutes (${heard.status}): ${sitesOnly(address)}. Stopped: coming back sooner would make it worse.`, noNote: true } };
          }
          if (again === RETRIES) return { no: refused(`${heard.status} ${RETRIES + 1} times`, address) };
          waited++;
          say(safe`${site} says to wait (${heard.status}): asking again in ${Math.ceil(ms / 1000)} s`);
        }
      } finally {
        mine.resolve();
      }
    },
    waited: () => waited,
    close: () => { over = true; },
  };
}
