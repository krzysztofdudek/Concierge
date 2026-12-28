import { done, failed, type Outcome } from '../../shared/domain/refusal.ts';
import { safe } from '../../shared/domain/secrets.ts';
import { badName, finishForgotten, type Command } from './command.ts';

export async function listProfiles({ profiles }: Command): Promise<Outcome> {
  const out = [];
  for (const name of await profiles.list()) out.push(safe`${name}${(await profiles.keepsWindow(name)) ? '  (always with its window)' : ''}`);
  return done(out);
}

export async function addProfile(command: Command, name: string): Promise<Outcome> {
  const { profiles } = command;
  const bad = badName(name);
  if (bad) return failed(bad);
  if ((await profiles.leftovers()).includes(name)) {
    const stuck = await finishForgotten(command, name);
    if (stuck) return failed(stuck);
  }
  const warning = await profiles.add(name);
  return done([safe`profile "${name}" is made`], warning ? [safe`${warning}`] : []);
}
