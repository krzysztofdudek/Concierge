import { done, failed, isRefusal, type Outcome } from '../../shared/domain/refusal.ts';
import { safe, type Safe } from '../../shared/domain/secrets.ts';
import { badName, finishForgotten, noProfile, turnOf, type Command } from './command.ts';

export type Forget = { yes?: boolean; wait?: number };

export async function forget(command: Command, name: string, { yes, wait }: Forget, alsoDrop: (name: string) => Promise<void>): Promise<Outcome> {
  const { profiles, queue, browser } = command;
  const bad = badName(name);
  if (bad) return failed(bad);
  const there = await profiles.has(name);
  if (!there && !(await profiles.leftovers()).includes(name)) return failed(noProfile(name));
  // Settings that cannot be read stop it here, before anything is deleted.
  await profiles.keepsWindow(name);
  const own = await profiles.ownScripts(name);
  const lie = own === null ? [] : [safe`Its scripts stay in ${own}`];
  if (!yes) {
    return {
      out: [
        safe`this deletes the profile "${name}" with all its sign-ins. They cannot come back: you would sign in again.`,
        safe`Learned scripts and results stay. To do it: concierge forget ${name} --yes`,
        ...lie,
      ],
      err: [],
      ends: 'failed',
    };
  }
  const kept: Safe[] = [];
  if (there) {
    const turn = await turnOf(command, name, 'forget', wait);
    if (isRefusal(turn)) return failed(turn);
    try {
      await turn.letTabsFinish();
      await browser.end(name);
      // Before the profile goes: after it, no forget would come back for this.
      await alsoDrop(name);
      const points = await profiles.setAside(name);
      if (points !== null) kept.push(safe`"${name}" was a link: the link is gone, and what is in ${points} stays`);
      await profiles.dropSettings(name);
      await queue.drop(name);
    } finally {
      await turn.release();
      command.turns.delete(turn);
    }
  }
  // Also what a forget that died left. A folder set aside goes last: until then it says that something is left.
  for (const left of await profiles.leftovers()) {
    const stuck = await finishForgotten(command, left);
    if (stuck) return failed(stuck, [], kept);
  }
  return done([safe`the profile "${name}" is forgotten`, ...lie], kept);
}
