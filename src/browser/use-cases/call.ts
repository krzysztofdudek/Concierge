import { isWebAddress, noWebAddress } from '../../shared/domain/address.ts';
import { refuse, type Refusal } from '../../shared/domain/refusal.ts';
import { safe, type Safe } from '../../shared/domain/secrets.ts';
import { isSignInUrl } from '../../shared/domain/signin.ts';
import { refusalOf, refused } from '../domain/answer.ts';
import { copyable } from '../domain/headers.ts';
import type { Heard, Tab } from '../ports/browser.ts';
import type { Fence } from './fence.ts';
import type { Pace } from './pace.ts';
import type { Watch } from './watch.ts';

export type CallOptions = { like?: string; method?: string; headers?: Record<string, string>; body?: unknown; reads?: boolean; credentials?: 'include' | 'same-origin'; pause?: number };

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
};

const ends = (no: Refusal): Unanswered => ({ no, ends: true });
const fails = (why: Safe): Unanswered => ({ no: refuse('failed', why), ends: false });

/** Asks the page's API from inside the page. */
export async function call({ tab, seen, sent, pace, fence, sending, came }: Calls, url: string, { like, method = 'GET', headers = {}, body, reads = false, credentials, pause }: CallOptions = {}): Promise<Reply | Unanswered> {
  const verb = method.toUpperCase();
  if (verb !== 'GET' && verb !== 'HEAD' && reads !== true) return ends(refuse('failed', safe`call only reads: ${verb} needs reads: true, which says that it changes nothing`));
  const address = new URL(url, tab.address()).href;
  if (!isWebAddress(address)) return ends(noWebAddress(address));
  const text = body === undefined || typeof body === 'string' ? body : JSON.stringify(body);
  let sends: Record<string, string> = typeof body === 'object' ? { 'content-type': 'application/json', ...headers } : { ...headers };
  let how: { credentials: 'include' | 'same-origin'; mode?: 'same-origin'; redirect?: 'error' } = { credentials: credentials ?? 'same-origin' };
  if (like) {
    const alike = sent.filter((one) => one.address.includes(like)).reverse();
    if (!alike.length) return fails(safe`the page has sent nothing to an address like ${like}`);
    const source = alike.find((one) => new URL(one.address).origin === new URL(address).origin);
    if (!source) return fails(safe`like: the page sent those headers to another site, so they do not go to ${address}`);
    const all = await source.headers();
    sends = { ...copyable(all), ...sends };
    // A redirect must not carry the copied headers on to another site.
    const same = new URL(address).origin === new URL(tab.address()).origin;
    how = { credentials: credentials ?? (all.cookie ? 'include' : 'same-origin'), ...(same ? { mode: 'same-origin' as const } : { redirect: 'error' as const }) };
  }
  const question = { address, method: verb, headers: sends, ...(text === undefined ? {} : { body: text }), ...how };
  const held = fence?.held() ?? 0;
  const answer = await pace.ask(address, pause, async () => {
    sending?.(address);
    const answered = seen.asks(address);
    let status: number | null = null;
    const got = await tab.ask(question).then((one) => { status = one.came ? one.status : null; return one; }).finally(() => answered(status));
    if (got.came) came?.(address, verb, got.status);
    return got;
  }, (got) => (got.came ? { status: got.status, retryAfter: got.headers['retry-after'] ?? seen.retryAfter(address) } : null));
  if ('no' in answer) return ends(answer.no);
  const kept = fence?.since(held);
  if (!answer.came && kept) return ends(kept);
  if (!answer.came) return fails(safe`${address} could not be asked: ${answer.why}`);
  const no = refusalOf(answer.status, answer.headers['cf-mitigated'] ?? null, answer.address);
  if (isSignInUrl(answer.address) && !isSignInUrl(address)) return ends(refuse('signed-out', safe`signed out: ${address} leads to the sign-in page ${answer.address}`));
  if (no) return ends(refused(no, address));
  return { status: answer.status, headers: answer.headers, url: answer.address, text: answer.text };
}
