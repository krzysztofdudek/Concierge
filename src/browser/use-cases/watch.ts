import { safe, type Safe } from '../../shared/domain/secrets.ts';
import { refuse, type Refusal } from '../../shared/domain/refusal.ts';
import { judge, judgeOwn } from '../domain/answer.ts';
import type { Tab } from '../ports/browser.ts';

export type Watch = { refusal(): Refusal | null; missing: Safe[]; stop(): void };

/** Keeps what the answers to a tab mean. The first refusal stays. */
export function watch(tab: Tab): Watch {
  let refusal: Refusal | null = null;
  const missing: Safe[] = [];
  const stop = tab.listen({
    answered(answer) {
      if (refusal) return;
      if (answer.navigation) { refusal = judge(answer.first, answer.address, answer.status, answer.challenge); return; }
      const own = judgeOwn(answer.site, answer.address, answer.status);
      refusal = own.refusal ?? null;
      if (own.missing) missing.push(own.missing);
    },
  });
  return { refusal: () => refusal, missing, stop };
}

export async function openPage(tab: Tab, address: string, seen: Watch): Promise<Refusal | null> {
  const opened = await tab.open(address);
  if (!opened.came) return seen.refusal() ?? refuse('failed', safe`${address} did not open: ${opened.why}`);
  await tab.settled();
  return seen.refusal() ?? judge(address, tab.address(), null);
}
