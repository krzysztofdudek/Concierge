import { done, failed, isRefusal, type Outcome } from '../../shared/domain/refusal.ts';
import { safe } from '../../shared/domain/secrets.ts';
import { ensureBrowser, known, turnOf, type Command } from './command.ts';

export async function signIn(command: Command, name: string, addresses: string[], waitMin?: number): Promise<Outcome> {
  const unknown = await known(command, name);
  if (unknown) return failed(unknown);
  const turn = await turnOf(command, name, 'sign-in', waitMin);
  if (isRefusal(turn)) return failed(turn);
  let session;
  try {
    const ready = await ensureBrowser(command, name, true, turn);
    if (isRefusal(ready)) return failed(ready);
    session = ready.session;
    for (const address of addresses) {
      const tab = await session.tab();
      const opened = await tab.open(address);
      if (!opened.came) command.say(command.quiet ? safe`a page did not open` : safe`${opened.why}`);
    }
    await ready.tidy();
  } finally {
    await turn.release();
    command.turns.delete(turn);
  }
  command.say(safe`the window of "${name}" is open: sign in there, then close it`);
  await session.closed();
  await session.leave();
  await command.profiles.noteSignIn(name);
  return done([safe`the window is closed`]);
}
