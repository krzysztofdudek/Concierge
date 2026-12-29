/** What `config.json` says about other computers. */
import { parseMay, type May } from '../../shared/domain/may.ts';

/** `may` as a sentence says what is wrong with the entry: that computer may ask nothing. */
export type Computer = { name: string; ssh: string; command: string | null; profiles: string[]; may: May | string | null };

const KEYS = ['ssh', 'command', 'profiles', 'may'];

const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

export const isElsewhere = (config: unknown): boolean => object(config) && config.browser === 'elsewhere';

/** A `serve` with schedules has its work, also with no computer named. */
export const scheduled = (config: unknown): boolean => object(config) && object(config.schedules) && Object.keys(config.schedules).length > 0;

export function computersOf(config: unknown): { computers: Computer[]; problems: string[] } {
  const listed = object(config) ? config.computers : undefined;
  const computers: Computer[] = [];
  const problems: string[] = [];
  if (listed === undefined) return { computers, problems };
  if (!object(listed)) return { computers, problems: ['"computers" in config.json is not a list by name'] };
  for (const [name, one] of Object.entries(listed)) {
    const { ssh, command = null, profiles } = object(one) ? one : {};
    if (typeof ssh !== 'string' || !/^[^-\s]\S*$/.test(ssh)) problems.push(`the computer "${name}" needs "ssh": the one word typed after ssh`);
    else if (command !== null && typeof command !== 'string') problems.push(`"command" of the computer "${name}" is not a path`);
    else if (!Array.isArray(profiles) || !profiles.length || !profiles.every((each) => typeof each === 'string' && /^[^-,\s][^,\s]*$/.test(each))) problems.push(`the computer "${name}" needs "profiles": the profiles it may use`);
    else {
      const entry = one as Record<string, unknown>;
      const other = Object.keys(entry).find((key) => !KEYS.includes(key));
      const parsed = entry.may === undefined ? null : parseMay(entry.may);
      const may = other !== undefined
        ? other.toLowerCase() === 'may' ? `"${other}" is to be written "may"` : `"${other}" is not one of its keys: ${KEYS.map((key) => `"${key}"`).join(', ')}`
        : typeof parsed === 'string' ? `its "may": ${parsed}` : parsed;
      if (typeof may === 'string') problems.push(`the computer "${name}" may ask nothing, its entry is broken: ${may}`);
      computers.push({ name, ssh, command, profiles: profiles as string[], may });
    }
  }
  return { computers, problems };
}
