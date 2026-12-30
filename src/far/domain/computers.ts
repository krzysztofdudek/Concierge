/** What `config.json` says about other computers. */
import { parseMay, type May } from '../../shared/domain/may.ts';
import { wordsOf } from '../../shared/domain/presence.ts';

/** `may` as a sentence says what is wrong with the entry: that computer may ask nothing. */
export type Computer = { name: string; ssh: string; command: string | null; profiles: string[]; may: May | string | null; there: string[] | null };

const KEYS = ['ssh', 'command', 'profiles', 'may', 'there'];

const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

export const needsThere = (name: string): string =>
  `the way to ${name} starts it when somebody connects, so it is not connected: put "there" into its entry in config.json, a command that ends with 0 while it runs`;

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
      // A `there` that cannot be run or is misspelled must not count as none: the computer would be connected, and may be started.
      const miswritten = Object.keys(entry).find((key) => key !== 'there' && key.toLowerCase() === 'there');
      const there = entry.there === undefined ? null : wordsOf(entry.there);
      const other = Object.keys(entry).find((key) => !KEYS.includes(key));
      const unknown = other === undefined ? null
        : other.toLowerCase() === 'may' ? `"${other}" is to be written "may"` : `"${other}" is not one of its keys: ${KEYS.map((key) => `"${key}"`).join(', ')}`;
      // Without a `there` that can be read, an unknown key may be the `there` the person meant.
      const unconnected = miswritten !== undefined ? `"${miswritten}" is to be written "there"`
        : entry.there !== undefined && !there ? '"there" is a command and its words, in a list'
        : there ? null : unknown;
      if (unconnected !== null) {
        problems.push(`the computer "${name}" is not connected: ${unconnected}`);
        continue;
      }
      const parsed = entry.may === undefined ? null : parseMay(entry.may);
      const may = unknown ?? (typeof parsed === 'string' ? `its "may": ${parsed}` : parsed);
      if (typeof may === 'string') problems.push(`the computer "${name}" may ask nothing, its entry is broken: ${may}`);
      computers.push({ name, ssh, command, profiles: profiles as string[], may, there });
    }
  }
  return { computers, problems };
}
