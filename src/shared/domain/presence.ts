/** What says whether a computer of `config.json` runs, and whether the way to it starts it. */

const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** A command and its arguments, as they are given to the system; null for anything else. */
export const wordsOf = (value: unknown): string[] | null =>
  Array.isArray(value) && value.length > 0 && value[0] !== '' && value.every((one) => typeof one === 'string' && !one.includes('\0')) ? value as string[] : null;

/** The `there` of a computer by its name, null when there is no such computer or it has none that can be run. */
export function thereOf(config: unknown, name: string): string[] | null {
  const computers = object(config) ? config.computers : undefined;
  const one = object(computers) && Object.hasOwn(computers, name) ? computers[name] : undefined;
  return object(one) ? wordsOf(one.there) : null;
}

/** OrbStack starts itself when its own program is used as the way to one of its computers. */
const STARTS = /(\/OrbStack( Helper)?\.app\/|\/\.orbstack\/|(^|\/)(orb|orbctl)["']?(\s|$))/i;

/** From what `ssh -G` says of a host. */
export const startsOnConnect = (said: string): boolean => said.split('\n').some((line) => /^proxycommand /i.test(line) && STARTS.test(line.slice('proxycommand '.length)));
