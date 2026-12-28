// The note of the schedules as it is read: a broken one counts as none.
import { safe, type Safe } from '../../shared/domain/secrets.ts';
import type { Memory } from '../ports/memory.ts';
import { noState, stateOf, type State } from '../domain/schedule.ts';

/** For `serve`, which puts a broken note out of the way and says so in its log. */
export async function readAndMend(memory: Memory, say: (line: Safe) => void): Promise<State> {
  const state = stateOf(await memory.read());
  if (state) return state;
  const at = await memory.aside((text) => stateOf(text) === null);
  if (at) say(safe`state.json was broken and is put aside as ${at}; it counts as none`);
  return noState();
}

/** For what only asks, and so changes nothing. */
export const readState = async (memory: Memory): Promise<State> => stateOf(await memory.read()) ?? noState();
