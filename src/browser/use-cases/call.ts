import { isWebAddress, noWebAddress } from '../../shared/domain/address.ts';
import { refuse, told, type Refusal } from '../../shared/domain/refusal.ts';
import { nameless, safe, sitesOnly, type Safe } from '../../shared/domain/secrets.ts';
import { isSignInUrl } from '../../shared/domain/signin.ts';
import { MOST_FORBIDDEN, refusalOf, refused } from '../domain/answer.ts';
import { copyable } from '../domain/headers.ts';
import { namedSite } from '../../shared/domain/named-site.ts';
import { sameSite } from '../domain/site.ts';
import type { Answer, Came, Heard, Tab } from '../ports/browser.ts';
import type { Fence } from './fence.ts';
import type { Said } from './leave.ts';
import type { Pace } from './pace.ts';
import type { Watch } from './watch.ts';

export type CallOptions = { like?: string; page?: string; method?: string; headers?: Record<string, string>; body?: unknown; reads?: boolean; credentials?: 'include' | 'same-origin'; pause?: number; as?: 'bytes'; take?: readonly number[]; to?: string };

/** Headers of a page that were kept, for the one origin the page sent them to. */
export type Kept = { origin: string; headers: Record<string, string>; cookies: boolean;
  /** The origin the page was led on to, when it sent them from another than its address names. */
  led?: string;
  /** What the page itself said of where it asked from and in which language, for a question with no page. */
  as?: Record<string, string> };

/** What `call(url, { like, page })` needs to do without the page. */
export type Keeping = {
  get(key: string): Promise<Kept | null>;
  set(key: string, kept: Kept | null): Promise<void>;
  /** The pages this command has opened for new headers, by the same key. */
  opened: Set<string>;
  /** Opens the page beside the script's tab, and leaves it as soon as a request that `fits` is heard. */
  hear(page: string, like: string, fits: (address: string) => boolean): Promise<Said[] | Refusal>;
};

export type Reply = { status: number; headers: Record<string, string>; url: string; text: string; bytes?: Uint8Array };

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
  /** A quiet profile keeps of a `Referer` only its site. */
  quiet?: boolean;
  /** The 403 that a script took one after the other in this run. */
  forbidden?: { inARow: number };
  /** What the script sends is what the person said yes to. */
  changes?: boolean;
};

const ends = (no: Refusal): Unanswered => ({ no, ends: true });
const fails = (why: Safe, hushed = why): Unanswered => ({ no: { ...refuse('failed', why), hushed }, ends: false });

/** Asks the page's API: from inside the page, or with kept headers without one. */
export async function call(calls: Calls, url: string, { like, page, method = 'GET', headers = {}, body, reads = false, credentials, pause, as, take, to }: CallOptions = {}): Promise<Reply | Unanswered> {
  const { tab, seen, sent, pace, fence, sending, came, keeping, changes, quiet, forbidden = { inARow: 0 } } = calls;
  const verb = method.toUpperCase();
  const own = verb === 'GET' || verb === 'HEAD';
  if (!own && reads !== true && !changes) return ends(told('failed', safe`call only reads: ${verb} needs reads: true, which says that it changes nothing`));
  if (page !== undefined && (!like || !keeping)) return fails(safe`page goes with like: the part of an address whose headers the page sends`);
  const address = new URL(url, page ?? tab.address()).href;
  if (!isWebAddress(address)) return ends(noWebAddress(address));
  if (page !== undefined && !isWebAddress(page)) return ends(noWebAddress(page));
  const mayTake = (one: number) => one === 403 || one === 404 || (one === 401 && to !== undefined);
  if (take !== undefined && !(Array.isArray(take) && take.every(mayTake))) return fails(safe`take is for 403 and 404, and for 401 only from a second host that to names`);
  if (as !== undefined && as !== 'bytes') return fails(safe`as can only be 'bytes'`);
  // Only what the script writes into `to`: never a site taken from the page, from an answer or from what was kept.
  const named = to === undefined ? null : namedSite(to);
  if (to !== undefined) {
    if (!like) return fails(safe`to goes with like: it says where else the copied headers may go`);
    if (!named) return fails(safe`to is one site, such as https://files.example, or its subdomains as https://*.files.example, and no more`);
    if (!/^https:/i.test(to) && new URL(page ?? tab.address()).protocol !== 'http:') return fails(safe`to is an https address, unless the page itself is http`);
  }
  const bytes = body instanceof Uint8Array;
  const text = body === undefined || typeof body === 'string' || body instanceof Uint8Array ? body : JSON.stringify(body);
  // In small letters, so that a header of the script takes the place of the copied one instead of standing beside it.
  const given = Object.fromEntries(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]));
  const sends: Record<string, string> = typeof body === 'object' && !bytes ? { 'content-type': 'application/json', ...given } : given;
  const content = text === undefined ? {} : { body: text };

  async function send(ask: () => Promise<Came<Answer> & { unallowed?: boolean }>, watched: boolean) {
    const before = fence?.held() ?? 0;
    const answer = await pace.ask(address, pause, async () => {
      sending?.(address);
      const answered = watched ? seen.asks(address) : null;
      let status: number | null = null;
      const got = await ask().then((one) => { status = one.came ? one.status : null; return one; }).finally(() => answered?.(status));
      if (got.came) came?.(address, verb, got.status);
      return got;
    }, (got) => (got.came ? { status: got.status, retryAfter: got.headers['retry-after'] ?? seen.retryAfter(address) } : null), changes && !own);
    return { answer, kept: fence?.since(before) };
  }

  /** `from` is the site whose page sent the copied headers. */
  function judged({ answer, kept }: Awaited<ReturnType<typeof send>>, from?: string, led?: string): Reply | Unanswered {
    if ('no' in answer) return ends(answer.no);
    if (!answer.came && kept) return ends(kept);
    if (!answer.came) return fails(safe`${address} could not be asked: ${answer.why}`, safe`a question could not be asked: ${sitesOnly(address)}`);
    const challenge = answer.headers['cf-mitigated'] ?? null;
    const no = refusalOf(answer.status, challenge, answer.address);
    if (isSignInUrl(answer.address) && !isSignInUrl(address)) return ends({ ...refuse('signed-out', safe`signed out: ${address} leads to the sign-in page ${answer.address}`), hushed: safe`signed out of ${sitesOnly(address)}: sign in again` });
    // A captcha or a challenge is about the whole site, whatever status it comes with.
    // A 401 is about the sign-in: only a host beside the page's own may know it for some of its files and not for others.
    const second = (one: string) => !!named?.(one) && new URL(one).origin !== from && new URL(one).origin !== led && new URL(one).origin !== new URL(page ?? tab.address()).origin;
    const taken = !!take?.includes(answer.status) && !refusalOf(200, challenge, answer.address) && (answer.status !== 401 || (second(address) && second(answer.address)));
    if (no && !taken) return ends(refused(no, address));
    forbidden.inARow = answer.status === 403 ? forbidden.inARow + 1 : 0;
    if (forbidden.inARow >= MOST_FORBIDDEN) return ends(refused(`403 ${MOST_FORBIDDEN} times in a row`, address));
    // Without a page the answer comes past the browser's own filter, and a script could save the cookie.
    const { 'set-cookie': _cookie, ...shown } = answer.headers;
    return { status: answer.status, headers: shown, url: answer.address, text: answer.text, ...(answer.bytes ? { bytes: answer.bytes } : {}) };
  }

  const target = new URL(address).origin;
  const held = fence?.mayGo ? { mayGo: fence.mayGo } : {};
  const isNamed = !!named?.(address);
  const binary = as === undefined ? {} : { as };
  /** Of the page's requests like it, the one whose headers may go to this address; the latest first. */
  function source<T extends { address: string }>(alike: T[], from: string): T | undefined {
    const origin = (one: T) => new URL(one.address).origin;
    const own = alike.find((one) => origin(one) === target);
    if (own || !isNamed) return own;
    return alike.find((one) => sameSite(one.address, from)) ?? (new Set(alike.map(origin)).size === 1 ? alike[0] : undefined);
  }
  const elsewhere = () => fails(safe`like: the page sent those headers to another site, so they do not go to ${address}`, safe`like: the page sent those headers to another site, so they do not go to ${sitesOnly(address)}`);

  const mayCarry = (sender: string) => (at: string) => new URL(at).origin === sender || !!named?.(at);
  /** By the browser's own requests, for what has no page to ask: kept headers, and a site that lets no page ask it. */
  async function direct(had: Kept, on: string) {
    const from = new URL(on).origin;
    const all = { referer: `${from}/`, ...(own && from === target ? {} : { origin: from }), ...had.as, ...had.headers, ...sends };
    const include = credentials === 'include' || (had.cookies && had.origin === target);
    return send(() => tab.direct({ address, method: verb, headers: all, ...content, ...binary, mayCarry: mayCarry(had.origin), credentials: include ? 'include' : 'same-origin' }), false);
  }
  function keptFrom(from: string, all: Record<string, string>, stood?: string): Kept {
    const led = stood !== undefined && isWebAddress(stood) && new URL(stood).origin !== new URL(page!).origin ? new URL(stood).origin : undefined;
    const said = Object.entries(all).filter(([name]) => /^(origin|referer|accept-language)$/i.test(name))
      .map(([name, value]) => [name.toLowerCase(), quiet && /^referer$/i.test(name) && URL.canParse(value) ? `${new URL(value).origin}/` : value]);
    return { origin: new URL(from).origin, headers: copyable(all), cookies: !!all.cookie, ...(led ? { led } : {}), ...(said.length ? { as: Object.fromEntries(said) } : {}) };
  }

  if (page !== undefined) {
    // An address of a page may say too much to be written down.
    const key = nameless(JSON.stringify([like, page]));
    const had = await keeping!.get(key);
    // A change goes only with headers that the page sends now: after a 401 nothing is sent a second time.
    if (had && (had.origin === target || isNamed) && (own || !changes)) {
      const got = await direct(had, page);
      // Once in a run the page is opened for new headers; a 401 after that, or a 403 that the script takes, is the site's word.
      const { answer } = got;
      const spent = !('no' in answer) && answer.came && (answer.status === 401 || (answer.status === 403 && !!take?.includes(403) && !answer.headers['cf-mitigated']));
      const stale = spent && !keeping!.opened.has(key);
      if (!stale) return judged(got, had.origin, had.led);
      await keeping!.set(key, null);
    }
    const fits = (one: string) => { const origin = new URL(one).origin; return origin === target || (isNamed && sameSite(one, page)); };
    const said = await keeping!.hear(page, like!, fits);
    if (!Array.isArray(said)) return ends(said);
    keeping!.opened.add(key);
    const from = source([...said].reverse(), page);
    if (!from) return elsewhere();
    const fresh = keptFrom(from.address, from.headers, from.led);
    await keeping!.set(key, fresh);
    return judged(await direct(fresh, page), fresh.origin, fresh.led);
  }

  if (like) {
    const alike = sent.filter((one) => one.address.includes(like)).reverse();
    if (!alike.length) return fails(safe`the page has sent nothing to an address like ${like}`, safe`the page has sent nothing that "like" asks for`);
    const from = source(alike, tab.address());
    if (!from) return elsewhere();
    const had = keptFrom(from.address, await from.headers());
    const how = credentials ?? (had.cookies && had.origin === target ? 'include' : 'same-origin');
    const got = await send(() => tab.ask({ address, method: verb, headers: { ...had.headers, ...sends }, ...content, ...binary, ...held, mayCarry: mayCarry(had.origin), credentials: how }), true);
    // A site of `to` may let no page ask it. What only reads is then asked by the browser itself.
    const unasked = !('no' in got.answer) && !got.answer.came && !!got.answer.unallowed && !got.kept && isNamed && had.origin !== target && (own || !changes);
    return judged(unasked ? await direct(had, tab.address()) : got, had.origin);
  }
  return judged(await send(() => tab.ask({ address, method: verb, headers: sends, ...content, ...binary, ...held, credentials: credentials ?? 'same-origin' }), true));
}
