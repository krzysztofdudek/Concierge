import { done, failed, type Outcome } from '../../shared/domain/refusal.ts';
import { safe } from '../../shared/domain/secrets.ts';
import { badName, type Command } from './command.ts';

export async function listProfiles({ profiles }: Command): Promise<Outcome> {
  const out = [];
  for (const name of await profiles.list()) out.push(safe`${name}${(await profiles.keepsWindow(name)) ? '  (always with its window)' : ''}`);
  return done(out);
}

export async function addProfile({ profiles }: Command, name: string): Promise<Outcome> {
  const bad = badName(name);
  if (bad) return failed(bad);
  const warning = await profiles.add(name);
  return done([safe`profile "${name}" is made`], warning ? [safe`${warning}`] : []);
}
