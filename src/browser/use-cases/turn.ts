import { refuse, type Refusal } from '../../shared/domain/refusal.ts';
import { safe, type Safe } from '../../shared/domain/secrets.ts';
import type { Clock } from '../../shared/ports/clock.ts';
import type { Place, Queue, Waiting } from '../ports/queue.ts';

export const describe = (one: Waiting): Safe => safe`${one.what} (process ${one.pid}) since ${new Date(one.since).toTimeString().slice(0, 8)}`;

export type Turn = {
  /** Set while a script has a tab open. */
  tabs: boolean;
  /** Lets a waiting command in, and takes the turn again after it. */
  yield(): Promise<void>;
  /** For what would pull the browser from under a script that waits between two of its steps, with its tabs open. */
  letTabsFinish(): Promise<void>;
  tabsWait(): Promise<boolean>;
  /** Whether anybody else is in the queue. */
  others(): Promise<boolean>;
  release(): Promise<void>;
};

export type Turns = { queue: Queue; clock: Clock; say(line: Safe): void };

export type Waited = { for: Safe; busy: Safe };
const BROWSER: Waited = { for: safe`the browser`, busy: safe`the browser is busy` };

/** `waited` names what is waited for, where the queue is not the browser's. */
export async function takeTurn({ queue, clock, say }: Turns, profile: string, what: string, waitMs: number, waited: Waited = BROWSER): Promise<Turn | Refusal> {
  let place: Place | null = null;
  let said = '';
  let gone = false;

  async function join(tabs: boolean, until: number): Promise<Refusal | null> {
    const mine = await queue.join(profile, what, tabs);
    place = mine;
    let ahead: Waiting | null = null;
    const got = await clock.wait(async () => {
      const state = await mine.state();
      ahead = state.ahead;
      if ((gone = state.gone)) return true;
      if (state.first && !state.held && await mine.hold()) return true;
      const now = ahead ? safe`waits for ${waited.for}: ${describe(ahead)} has it` : safe``;
      if (now && now !== said) { say(now); said = now; }
      return false;
    }, until);
    if (got && !gone) return null;
    await mine.leave();
    place = null;
    if (gone) return refuse('wrong', safe`the profile "${profile}" was forgotten meanwhile`);
    return refuse('busy', safe`${waited.busy}: ${ahead ? describe(ahead) : 'another command'} has it`);
  }

  const busy = await join(false, clock.now() + waitMs);
  if (busy) return busy;

  const turn: Turn = {
    tabs: false,
    async yield() {
      if (!place || !(await place.others()).length) return;
      await place.leave();
      await join(turn.tabs, Number.POSITIVE_INFINITY);
    },
    async tabsWait() {
      return !!place && (await place.others()).some((one) => one.tabs);
    },
    async others() {
      return !!place && (await place.others()).length > 0;
    },
    async letTabsFinish() {
      while (await turn.tabsWait()) await turn.yield();
    },
    async release() {
      const held = place;
      place = null;
      await held?.leave();
    },
  };
  return turn;
}
