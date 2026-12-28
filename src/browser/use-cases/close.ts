import { done, failed, isRefusal, type Outcome } from '../../shared/domain/refusal.ts';
import { safe } from '../../shared/domain/secrets.ts';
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

export async function turns(command: Command, name: string): Promise<Outcome> {
  const unknown = await known(command, name);
  if (unknown) return failed(unknown);
  const { holder, waiting } = await command.queue.look(name);
  return done([
    holder ? safe`has it: ${describe(holder)}` : safe`the browser is free`,
    ...waiting.map((one) => safe`waits:  ${describe(one)}`),
  ]);
}
