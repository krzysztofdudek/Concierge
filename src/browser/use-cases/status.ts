import type { Kind, Outcome } from '../../shared/domain/refusal.ts';
import { joined, safe, type Safe } from '../../shared/domain/secrets.ts';
import { VERSION } from '../../shared/domain/version.ts';
import type { Command } from './command.ts';

/** Reads only: it takes no turn, mends nothing and asks no page. */
export async function status({ profiles, browser }: Command): Promise<Outcome> {
  const says = (what: Safe, ends?: Kind): Outcome => ({ out: [safe`concierge ${VERSION} ${what}`], err: [], ...(ends ? { ends } : {}) });
  const trouble = await profiles.trouble();
  if (trouble) return says(safe`is broken: ${trouble}`, 'failed');
  const [half] = await profiles.leftovers();
  if (half !== undefined) return says(safe`is broken: the profile "${half}" is only half deleted, and its sign-ins are still on this computer. "concierge forget ${half} --yes" finishes it`, 'failed');
  const lacks = await browser.failure();
  if (lacks !== null) return says(safe`is broken: ${lacks}`, 'failed');
  const listed: { name: string; runs: boolean; signedIn: boolean }[] = [];
  const names = await profiles.list();
  for (const name of names) {
    const found = await browser.look(name);
    if (typeof found === 'object') return says(safe`is broken: the browser of "${name}" (process ${found.silent}) does not answer; "concierge close ${name}" ends it`, 'failed');
    listed.push({ name, runs: found === 'runs', signedIn: await profiles.signedIn(name) });
  }
  const fetches = (await browser.fetched()) ? safe`` : safe`. Chromium is not here yet: the first command fetches it`;
  const waits = (what: Safe) => says(safe`waits for you: ${what}${fetches}`, 'signed-out');
  const [first] = names;
  if (first === undefined) return waits(safe`there is no profile yet. "concierge profiles add <name>", then "concierge sign-in <name> <address>"`);
  if (!listed.some((one) => one.signedIn)) return waits(safe`nobody has signed in yet. "concierge sign-in ${first} <address>"`);
  // Every profile has words of its own: words after one name alone were read as true of the names beside it too.
  const each = listed.map(({ name, runs, signedIn }) => safe`${name} (${signedIn ? 'signed in once' : 'nobody signed in yet'}${runs ? safe`, its browser runs` : safe``})`);
  return says(safe`works: ${names.length} ${names.length === 1 ? 'profile' : 'profiles'}: ${joined(each, '; ')}${fetches}`);
}
