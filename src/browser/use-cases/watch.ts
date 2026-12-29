import { leadsAway } from '../../shared/domain/address.ts';
import { safe, sitesOnly, type Safe } from '../../shared/domain/secrets.ts';
import { refuse, type Refusal } from '../../shared/domain/refusal.ts';
import { judge, judgeOwn } from '../domain/answer.ts';
import type { Answered, Tab } from '../ports/browser.ts';

export type Watch = {
  refusal(): Refusal | null;
  missing: Safe[];
  stop(): void;
  /**
   * A script asks this address itself: what the site says about waiting in the answer to that question is the pace's
   * to answer. Call what comes back with the status of that answer, or null when none came.
   */
  asks(address: string): (status: number | null) => void;
  /** The `Retry-After` of the last answer to such a question; the page itself cannot read it from another site. */
  retryAfter(address: string): string | null;
};

/** Keeps what the answers to a tab mean. The first refusal stays. */
export function watch(tab: Tab): Watch {
  let refusal: Refusal | null = null;
  const missing: Safe[] = [];
  const asked = new Map<string, string | null>();
  // While a question is open its answer cannot be told from one to the page's own request there, so 429s are held.
  const open = new Map<string, Answered[]>();
  const keep = (answer: Answered) => {
    if (refusal) return;
    if (answer.navigation) { refusal = judge(answer.first, answer.address, answer.status, answer.challenge); return; }
    const own = judgeOwn(answer.site, answer.address, answer.status);
    refusal = own.refusal ?? null;
    if (own.missing && !answer.foreign) missing.push(own.missing);
  };
  const stop = tab.listen({
    answered(answer) {
      if (!answer.navigation && asked.has(answer.first)) {
        asked.set(answer.first, answer.retryAfter);
        const held = open.get(answer.first);
        if (held && answer.status === 429) { held.push(answer); return; }
      }
      keep(answer);
    },
  });
  return {
    refusal: () => refusal,
    missing,
    stop,
    asks(address) {
      asked.set(address, null);
      const held: Answered[] = [];
      open.set(address, held);
      return (status) => {
        open.delete(address);
        // One of them was the answer to the question itself; the others were the page's.
        held.slice(status === 429 ? 1 : 0).forEach(keep);
      };
    },
    retryAfter: (address) => asked.get(address) ?? null,
  };
}

export async function openPage(tab: Tab, address: string, seen: Watch): Promise<Refusal | null> {
  const opened = await tab.open(address);
  if (!opened.came) return seen.refusal() ?? { ...refuse('failed', safe`${address} did not open: ${opened.why}`), hushed: safe`a page did not open: ${sitesOnly(address)}` };
  await tab.settled();
  return seen.refusal() ?? leadsAway(tab.address()) ?? judge(address, tab.address(), null);
}
