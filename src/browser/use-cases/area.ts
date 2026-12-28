import { refuse, type Refusal } from '../../shared/domain/refusal.ts';
import { joined, safe } from '../../shared/domain/secrets.ts';
import { isProfileName } from '../domain/profile.ts';
import { profileOfArea } from '../domain/area.ts';
import type { Areas } from '../ports/areas.ts';
import { noProfile, type Command } from './command.ts';

/** The profile of the area of work of the folder a command runs in, for one that names none. */
type Placed = Command & { areas: Areas; folder: string };

/** With `null` for the last word, no area that fits is `null` and no refusal. */
export function profileOfFolder(command: Placed): Promise<string | Refusal>;
export function profileOfFolder(command: Placed, none: null): Promise<string | Refusal | null>;
export async function profileOfFolder(command: Placed, none?: null): Promise<string | Refusal | null> {
  const { names, unread } = await command.areas.fitting(command.folder);
  for (const card of unread) command.say(safe`the card ${card} cannot be read, so it counts as not there`);
  const [area, ...others] = names;
  if (area === undefined || others.length) {
    if (none !== undefined) return none;
    const profiles = await command.profiles.list();
    const why = area === undefined ? safe`no card of an area fits this folder` : safe`the areas ${names.join(' and ')} fit this folder alike`;
    const have = profiles.length ? safe`name the profile, one of: ${joined(profiles.map((one) => safe`${one}`), ', ')}` : safe`there is no profile yet: make one with "concierge profiles add <name>"`;
    return refuse('wrong', safe`${why}; ${have}`);
  }
  const name = profileOfArea(area);
  if (!isProfileName(name)) return refuse('wrong', safe`the area "${area}" of this folder cannot name a profile: name one on the command line`);
  if (!(await command.profiles.has(name))) return noProfile(name);
  command.say(safe`profile: ${name} (the area of this folder)`);
  return name;
}

/** The profile of the folder's area, for a command whose profiles are on another computer. */
export async function areaProfile(command: { areas: Areas; folder: string; say: Command['say'] }): Promise<string | null> {
  const { names, unread } = await command.areas.fitting(command.folder);
  for (const card of unread) command.say(safe`the card ${card} cannot be read, so it counts as not there`);
  const name = names.length === 1 ? profileOfArea(names[0]!) : '';
  return isProfileName(name) ? name : null;
}
