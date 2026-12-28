// A page that is opened only for the headers it sends, and left as soon as they are heard.
import { leadsAway } from '../../shared/domain/address.ts';
import { firstLine, refuse, type Refusal } from '../../shared/domain/refusal.ts';
import { safe } from '../../shared/domain/secrets.ts';
import type { Clock } from '../../shared/ports/clock.ts';
import { judge } from '../domain/answer.ts';
import { nap } from '../domain/pace.ts';
import type { Heard, Tab } from '../ports/browser.ts';
import { scrollThrough } from './scroll.ts';
import { openPage, type Watch } from './watch.ts';

export type Said = { address: string; headers: Record<string, string>;
  /** Where the page stood when it sent this. */
  led: string };

/** How long the page has to send what is waited for. */
const SENDS_WITHIN_MS = 60_000;

/**
 * Opens `page` in `tab` and leaves it at the first request like it whose address `fits`, without waiting for the page to
 * load. Without one, the requests like it that the page sent to other sites, once it has settled and was scrolled.
 */
export async function hearAndLeave(clock: Clock, tab: Tab, seen: Watch, page: string, like: string, fits: (address: string) => boolean): Promise<Said[] | Refusal> {
  let first: Heard | null = null;
  const others: Heard[] = [];
  let walked: { refusal: Refusal | null } | { broke: unknown } | null = null;
  const heard = Promise.withResolvers<void>();
  const over = () => !!first || (!!walked && ('broke' in walked || !!walked.refusal || !!others.length));
  const look = () => { if (over()) heard.resolve(); };
  const stop = tab.listen({
    asked(request) {
      // The request for a page itself does not carry the headers that the page sends.
      if (first || request.navigation || !request.address.includes(like)) return;
      if (!fits(request.address)) { others.push(request); return; }
      first = request;
      heard.resolve();
    },
  });
  const walk = async () => {
    const stopped = await openPage(tab, page, seen);
    if (stopped || first) return stopped;
    await scrollThrough(tab);
    return seen.refusal();
  };
  // Once the page is left, what was still going on in it fails, and nobody asks how.
  void walk().then((refusal) => { walked = { refusal }; look(); }, (broke: unknown) => { walked = { broke }; look(); });
  try {
    // The request wakes it at once; the clock only ends the minute.
    await Promise.race([heard.promise, clock.wait(nap(over), clock.now() + SENDS_WITHIN_MS)]);
    const request = first as Heard | null;
    if (request) {
      const no = seen.refusal() ?? leadsAway(tab.address()) ?? judge(page, tab.address(), null);
      const led = tab.address();
      const headers = await tab.leaveWith(request);
      return no ?? [{ address: request.address, headers, led }];
    }
    const ended = walked as { refusal: Refusal | null } | { broke: unknown } | null;
    if (ended && 'broke' in ended) return refuse('failed', safe`${firstLine(ended.broke)}`);
    if (ended?.refusal) return ended.refusal;
    if (others.length) return await Promise.all(others.map(async (one) => ({ address: one.address, headers: await one.headers(), led: tab.address() })));
    return { ...refuse('failed', safe`the page sent nothing to an address like ${like} within a minute`), hushed: safe`the page sent nothing that "like" asks for within a minute` };
  } finally {
    stop();
  }
}
