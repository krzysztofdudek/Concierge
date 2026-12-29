import type { May } from '../../shared/domain/may.ts';

/** A command in parts, as it goes to the computer with the browser. */
export type Parts = { command: string; profile: string | null; words: string[]; flags: Record<string, unknown>; args: Record<string, unknown> };

export const GOES_FAR = ['look', 'requests', 'check', 'ask', 'run', 'scripts'];

const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const word = (value: unknown): value is string => typeof value === 'string' && !value.startsWith('-') && !value.includes('\0');
const value = (one: unknown): boolean => one === true || typeof one === 'number' || (typeof one === 'string' && !one.includes('\0'));
// The limits and `--out` are for this side alone to say.
const named = (one: Record<string, unknown>): boolean => Object.entries(one).every(([name, each]) => /^\w[\w.-]*$/.test(name) && !['asked-from-far', 'asked-from-far-may', 'out', 'wait'].includes(name) && (Array.isArray(each) ? each.every(value) : value(each)));

/** The parts of a message from the other computer, or nothing when they are not a command. */
export function partsOf(message: Record<string, unknown>): Parts | null {
  const { command, profile, words, flags, args } = message;
  const fits = typeof command === 'string' && GOES_FAR.includes(command) && (profile === null || (word(profile) && profile !== ''))
    && Array.isArray(words) && words.every(word) && object(flags) && named(flags) && object(args) && named(args);
  return fits ? { command, profile: profile as string | null, words: words as string[], flags, args } : null;
}

/** Each flag is one word, so that nothing of the other computer is read as a flag. */
export function argvOf({ command, profile, words, flags, args }: Parts, { profiles, may, out, wait }: { profiles: readonly string[]; may: May | null; out: string; wait: unknown }): string[] {
  const flag = ([name, each]: [string, unknown]) => [each].flat().map((one) => (one === true ? `--${name}` : `--${name}=${String(one)}`));
  const waits = command !== 'scripts' && typeof wait === 'number' && wait >= 0;
  return [command, '--asked-from-far', profiles.join(','), `--asked-from-far-may=${JSON.stringify(may)}`, ...(profile === null ? [] : [profile]), ...words,
    ...Object.entries(flags).flatMap(flag), ...Object.entries(args).flatMap(flag),
    ...(waits ? [`--wait=${wait}`] : []), ...(['check', 'scripts'].includes(command) ? [] : [`--out=${out}`])];
}
