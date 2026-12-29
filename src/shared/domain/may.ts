/** What `may` in config.json lets another computer ask, beyond the profiles. */
import { isPlainName } from './names.ts';
import { namedSite } from './named-site.ts';

export type May = { sites: string[] | null; scripts: Record<string, string[]> };

/** Flags of Concierge: they are no argument of a script, so `may` cannot name them. */
const OWN = ['out', 'wait', 'most', 'reads', 'asked-from-far', 'asked-from-far-may'];

const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** A sentence instead, when it cannot be read as meant: then nothing is allowed, never everything. */
export function parseMay(value: unknown): May | string {
  if (!object(value)) return '"may" is not an object with "sites" and "scripts"';
  const other = Object.keys(value).find((key) => key !== 'sites' && key !== 'scripts');
  if (other !== undefined) return `"may" holds "${other}", which is neither "sites" nor "scripts"`;
  const { sites, scripts = {} } = value;
  if (sites !== undefined) {
    if (!Array.isArray(sites)) return '"sites" is not a list';
    const bad = sites.find((one) => !namedSite(one));
    if (bad !== undefined) return `"sites" holds ${JSON.stringify(bad)}, which is no site such as https://garden.example or https://*.files.example`;
  }
  if (!object(scripts)) return '"scripts" is not a list of names, each with its arguments';
  for (const [name, args] of Object.entries(scripts)) {
    if (!isPlainName(name)) return `"scripts" holds "${name}", which is no name of a script`;
    if (!Array.isArray(args) || !args.every((one) => typeof one === 'string' && /^\w[\w.-]*$/.test(one))) return `the script "${name}" needs the list of the names of its arguments, [] for none`;
    const own = args.find((one) => OWN.includes(one as string));
    if (own !== undefined) return `the script "${name}" names "${own}", which is a flag of Concierge and no argument of a script`;
  }
  return { sites: (sites as string[] | undefined) ?? null, scripts: scripts as Record<string, string[]> };
}

/** As `serve` hands it to the program that it starts; `null` for a computer without one. */
export function mayOfFlag(text: string): May | null | string {
  let value: unknown;
  try { value = JSON.parse(text); } catch (e) {
    if (e instanceof SyntaxError) return 'it is not JSON';
    throw e;
  }
  if (value === null) return null;
  // Its absent `sites` are written as null on the way.
  return parseMay(object(value) && value.sites === null ? { ...value, sites: undefined } : value);
}

/** Whether an address lies on one of the sites; one with a name or a password before its host does not. */
export function onSites(sites: readonly string[], address: string): boolean {
  if (!URL.canParse(address)) return false;
  const { username, password } = new URL(address);
  return !username && !password && sites.some((one) => namedSite(one)!(address));
}
