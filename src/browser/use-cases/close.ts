import { done, failed, isRefusal, type Outcome, type Refusal } from '../../shared/domain/refusal.ts';
import { safe, type Safe } from '../../shared/domain/secrets.ts';
import { known, turnOf, type Command } from './command.ts';
import { describe } from './turn.ts';

export async function close(command: Command, name: string, waitMin?: number): Promise<Outcome> {
  const unknown = await known(command, name);
  if (unknown) return failed(unknown);
  const turn = await turnOf(command, name, 'close', waitMin);
  if (isRefusal(turn)) return failed(turn);
  try {
    await turn.letTabsFinish();
    const ended = await command.browser.end(name);
    return done([ended ? safe`the browser of "${name}" is closed` : safe`no browser of "${name}" runs`]);
  } finally {
    await turn.release();
    command.turns.delete(turn);
  }
}

/** One after the other, so that a busy profile keeps none of the others open. */
export async function closeAll(command: Command, waitMin?: number): Promise<Outcome> {
  const names = await command.profiles.list();
  if (!names.length) return done([safe`there is no profile, so no browser runs`]);
  const out: Safe[] = [];
  const not: Refusal[] = [];
  for (const name of names) {
    const one = await close(command, name, waitMin);
    out.push(...one.out);
    if (one.refusal) not.push(one.refusal);
  }
  const [first, ...others] = [...not.filter((one) => one.refused === 'busy'), ...not.filter((one) => one.refused !== 'busy')];
  return first ? failed(first, out, others.map((one) => one.why)) : done(out);
}

export async function turns(command: Command, name: string): Promise<Outcome> {
  const unknown = await known(command, name);
  if (unknown) return failed(unknown);
  const { holder, waiting } = await command.queue.look(name);
  return done([
    holder ? safe`has it: ${describe(holder)}` : safe`the browser is free`,
    ...waiting.map((one) => safe`waits:  ${describe(one)}`),
  ]);
}
