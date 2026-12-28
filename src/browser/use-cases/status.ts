import type { Kind, Outcome } from '../../shared/domain/refusal.ts';
import { safe, type Safe } from '../../shared/domain/secrets.ts';
import { VERSION } from '../../shared/domain/version.ts';
import type { Command } from './command.ts';

/** Reads only: it takes no turn, mends nothing and asks no page. */
export async function status({ profiles, browser }: Command): Promise<Outcome> {
  const says = (what: Safe, ends?: Kind): Outcome => ({ out: [safe`concierge ${VERSION} ${what}`], err: [], ...(ends ? { ends } : {}) });
  const trouble = await profiles.trouble();
  if (trouble) return says(safe`is broken: ${trouble}`, 'failed');
  const [half] = await profiles.leftovers();
  if (half !== undefined) return says(safe`is broken: the profile "${half}" is only half deleted, and its sign-ins are still on this computer. "concierge forget ${half} --yes" finishes it`, 'failed');
  const listed: Safe[] = [];
  let signedIn = false;
  const names = await profiles.list();
  for (const name of names) {
    const found = await browser.look(name);
    if (typeof found === 'object') return says(safe`is broken: the browser of "${name}" (process ${found.silent}) does not answer; "concierge close ${name}" ends it`, 'failed');
    listed.push(found === 'runs' ? safe`${name} (its browser runs)` : safe`${name}`);
    signedIn ||= await profiles.signedIn(name);
  }
  const fetches = (await browser.fetched()) ? safe`` : safe`. Chromium is not here yet: the first command fetches it`;
  const waits = (what: Safe) => says(safe`waits for you: ${what}${fetches}`, 'signed-out');
  const [first] = names;
  if (first === undefined) return waits(safe`there is no profile yet. "concierge profiles add <name>", then "concierge sign-in <name> <address>"`);
  if (!signedIn) return waits(safe`nobody has signed in yet. "concierge sign-in ${first} <address>"`);
  let line = safe`works: ${names.length} ${names.length === 1 ? 'profile' : 'profiles'}`;
  for (const one of listed) line = safe`${line}, ${one}`;
  return says(safe`${line}${fetches}`);
}
