// What a script keeps is read and written by one run of it at a time, also while that run lets others have the browser.
import { DEFAULT_WAIT_MIN, type Command } from '../../browser/use-cases/command.ts';
import { takeTurn } from '../../browser/use-cases/turn.ts';
import { isRefusal, type Refusal } from '../../shared/domain/refusal.ts';
import { safe } from '../../shared/domain/secrets.ts';
import { laneOf } from '../domain/lane.ts';

const BEFORE = { for: safe`the run of this script before it`, busy: safe`this script is busy` };

/** `work` gets what is left of the minutes it may wait. */
export async function alone<T>(command: Command, profile: string, folder: string, what: string, waitMin: number | undefined, work: (leftMin: number) => Promise<T>): Promise<T | Refusal> {
  const until = command.clock.now() + (waitMin ?? DEFAULT_WAIT_MIN) * 60_000;
  const turn = await takeTurn(command, laneOf(profile, folder), what, until - command.clock.now(), BEFORE);
  if (isRefusal(turn)) return turn;
  command.turns.add(turn);
  try {
    return await work(Math.max(0, until - command.clock.now()) / 60_000);
  } finally {
    await turn.release();
    command.turns.delete(turn);
  }
}
