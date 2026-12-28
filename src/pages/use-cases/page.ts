import { leadsAway } from '../../shared/domain/address.ts';
import type { Hold, Tab } from '../../browser/ports/browser.ts';
import { refuse, type Refusal } from '../../shared/domain/refusal.ts';
import { safe } from '../../shared/domain/secrets.ts';

export const holdOf = (tab: Tab, reads: string[]): Promise<Hold> =>
  tab.holdBack((method, address) => method === 'GET' || method === 'HEAD' || reads.some((text) => address.includes(text)));

export const heldRefusal = (hold: Hold): Refusal | null => hold.held().length
  ? refuse('failed', safe`held back, a click would have sent ${hold.held().map((one) => safe`${one.method} ${one.address}`).join(', ')}; --reads <text> lets through what only reads`)
  : null;

export async function click(tab: Tab, text: string): Promise<Refusal | null> {
  if (!(await tab.click(text))) return refuse('failed', safe`nothing that shows "${text}" could be clicked`);
  await tab.settled();
  return leadsAway(tab.address());
}
