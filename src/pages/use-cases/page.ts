import { leadsAway } from '../../shared/domain/address.ts';
import type { Heard, Hold, Tab } from '../../browser/ports/browser.ts';
import { refuse, type Refusal } from '../../shared/domain/refusal.ts';
import { joined, safe, sitesOnly, type Safe } from '../../shared/domain/secrets.ts';

export const holdOf = (tab: Tab, reads: string[]): Promise<Hold> =>
  tab.holdBack((method, address) => method === 'GET' || method === 'HEAD' || reads.some((text) => address.includes(text)));

export const ANOTHERS = safe`a request of a frame of another site`;

const sent = (hold: Hold, address: (one: Heard) => Safe | string) => joined(hold.held().map((one) => (one.foreign ? ANOTHERS : safe`${one.method} ${address(one)}`)), ', ');

export const heldRefusal = (hold: Hold): Refusal | null => hold.held().length
  ? { ...refuse('failed', safe`held back, a click would have sent ${sent(hold, (one) => one.address)}; --reads <text> lets through what only reads`), hushed: safe`held back, a click would have sent ${sent(hold, (one) => sitesOnly(one.address))}` }
  : null;

export async function click(tab: Tab, text: string): Promise<Refusal | null> {
  if (!(await tab.click(text))) return { ...refuse('failed', safe`nothing that shows "${text}" could be clicked`), hushed: safe`there was nothing to click` };
  await tab.settled();
  return leadsAway(tab.address());
}
