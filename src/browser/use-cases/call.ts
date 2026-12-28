import { isWebAddress, noWebAddress } from '../../shared/domain/address.ts';
import { refuse, type Refusal } from '../../shared/domain/refusal.ts';
import { safe, type Safe } from '../../shared/domain/secrets.ts';
import { isSignInUrl } from '../../shared/domain/signin.ts';
import { refusalOf, refused } from '../domain/answer.ts';
import { copyable } from '../domain/headers.ts';
import type { Answer, Came, Heard, Tab } from '../ports/browser.ts';
import type { Fence } from './fence.ts';
import type { Pace } from './pace.ts';
import type { Watch } from './watch.ts';

export type CallOptions = { like?: string; page?: string; method?: string; headers?: Record<string, string>; body?: unknown; reads?: boolean; credentials?: 'include' | 'same-origin'; pause?: number };

/** Headers of a page that were kept, for the one origin the page sent them to. */
export type Kept = { origin: string; headers: Record<string, string>; cookies: boolean };

/** What `call(url, { like, page })` needs to do without the page. */
export type Keeping = {
  get(key: string): Promise<Kept | null>;
  set(key: string, kept: Kept | null): Promise<void>;
  /** The pages this command has opened for new headers, by the same key. */
  opened: Set<string>;
  open(address: string, like: string): Promise<Refusal | null>;
};

export type Reply = { status: number; headers: Record<string, string>; url: string; text: string };

/** Why a question got no answer. `ends` says that nothing more may be asked. */
export type Unanswered = { no: Refusal; ends: boolean };

export type Calls = {
  tab: Tab; seen: Watch;
  /** Everything the page has sent so far. */
  sent: Heard[];
  pace: Pace;
  fence?: Fence;
  /** Runs before each request that goes out; may throw to keep it from going. */
  sending?(address: string): void;
  came?(address: string, method: string, status: number): void;
  keeping?: Keeping;
  /** What the script sends is what the person said yes to. */
  changes?: boolean;
};

const ends = (no: Refusal): Unanswered => ({ no, ends: true });
const fails = (why: Safe): Unanswered => ({ no: refuse('failed', why), ends: false });

/** Asks the page's API: from inside the page, or with kept headers without one. */
export async function call(calls: Calls, url: string, { like, page, method = 'GET', headers = {}, body, reads = false, credentials, pause }: CallOptions = {}): Promise<Reply | Unanswered> {
  const { tab, seen, sent, pace, fence, sending, came, keeping, changes } = calls;
  const verb = method.toUpperCase();
  const own = verb === 'GET' || verb === 'HEAD';
  if (!own && reads !== true && !changes) return ends(refuse('failed', safe`call only reads: ${verb} needs reads: true, which says that it changes nothing`));
  if (page !== undefined && (!like || !keeping)) return fails(safe`page goes with like: the part of an address whose headers the page sends`);
  const address = new URL(url, page ?? tab.address()).href;
  if (!isWebAddress(address)) return ends(noWebAddress(address));
  if (page !== undefined && !isWebAddress(page)) return ends(noWebAddress(page));
  const bytes = body instanceof Uint8Array;
  const text = body === undefined || typeof body === 'string' || body instanceof Uint8Array ? body : JSON.stringify(body);
  let sends: Record<string, string> = typeof body === 'object' && !bytes ? { 'content-type': 'application/json', ...headers } : { ...headers };
  const content = text === undefined ? {} : { body: text };

  async function send(ask: () => Promise<Came<Answer>>, watched: boolean) {
    const held = fence?.held() ?? 0;
    const answer = await pace.ask(address, pause, async () => {
      sending?.(address);
      const answered = watched ? seen.asks(address) : null;
      let status: number | null = null;
      const got = await ask().then((one) => { status = one.came ? one.status : null; return one; }).finally(() => answered?.(status));
      if (got.came) came?.(address, verb, got.status);
      return got;
    }, (got) => (got.came ? { status: got.status, retryAfter: got.headers['retry-after'] ?? seen.retryAfter(address) } : null), changes && !own);
    return { answer, kept: fence?.since(held) };
  }

  function judged({ answer, kept }: Awaited<ReturnType<typeof send>>): Reply | Unanswered {
    if ('no' in answer) return ends(answer.no);
    if (!answer.came && kept) return ends(kept);
    if (!answer.came) return fails(safe`${address} could not be asked: ${answer.why}`);
    const no = refusalOf(answer.status, answer.headers['cf-mitigated'] ?? null, answer.address);
    if (isSignInUrl(answer.address) && !isSignInUrl(address)) return ends(refuse('signed-out', safe`signed out: ${address} leads to the sign-in page ${answer.address}`));
    if (no) return ends(refused(no, address));
    // Without a page the answer comes past the browser's own filter, and a script could save the cookie.
    const { 'set-cookie': _cookie, ...shown } = answer.headers;
    return { status: answer.status, headers: shown, url: answer.address, text: answer.text };
  }

  const key = JSON.stringify([like, page]);
  if (page !== undefined) {
    const had = await keeping!.get(key);
    // A change goes only with headers that the page sends now: after a 401 nothing is sent a second time.
    if (had && had.origin === new URL(address).origin && (own || !changes)) {
      const from = new URL(page).origin;
      const all = { referer: `${from}/`, ...(own && from === had.origin ? {} : { origin: from }), ...had.headers, ...sends };
      const got = await send(() => tab.direct({ address, method: verb, headers: all, ...content, credentials: credentials === 'include' || had.cookies ? 'include' : 'same-origin' }), false);
      // Once in a run the page is opened for new headers; a 401 after that is the site's word.
      const stale = !('no' in got.answer) && got.answer.came && got.answer.status === 401 && !keeping!.opened.has(key);
      if (!stale) return judged(got);
      await keeping!.set(key, null);
    }
  }

  let since = sent;
  if (page !== undefined) {
    const before = sent.length;
    const stopped = await keeping!.open(page, like!);
    if (stopped) return ends(stopped);
    keeping!.opened.add(key);
    since = sent.slice(before);
  }
  let how: { credentials: 'include' | 'same-origin'; mode?: 'same-origin'; redirect?: 'error' } = { credentials: credentials ?? 'same-origin' };
  if (like) {
    const alike = since.filter((one) => one.address.includes(like)).reverse();
    if (!alike.length) return fails(safe`the page has sent nothing to an address like ${like}`);
    const source = alike.find((one) => new URL(one.address).origin === new URL(address).origin);
    if (!source) return fails(safe`like: the page sent those headers to another site, so they do not go to ${address}`);
    const all = await source.headers();
    if (page !== undefined) await keeping!.set(key, { origin: new URL(address).origin, headers: copyable(all), cookies: !!all.cookie });
    sends = { ...copyable(all), ...sends };
    // A redirect must not carry the copied headers on to another site.
    const same = new URL(address).origin === new URL(tab.address()).origin;
    how = { credentials: credentials ?? (all.cookie ? 'include' : 'same-origin'), ...(same ? { mode: 'same-origin' as const } : { redirect: 'error' as const }) };
  }
  return judged(await send(() => tab.ask({ address, method: verb, headers: sends, ...content, ...how }), true));
}
