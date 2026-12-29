import { refuse, type Refusal } from '../../shared/domain/refusal.ts';
import { safe, safeUrl } from '../../shared/domain/secrets.ts';
import { isAddress, isHere, notOnSites, ofThisComputer } from '../domain/limits.ts';
import { onSites } from '../../shared/domain/may.ts';
import type { Browser, Tab } from '../ports/browser.ts';

/**
 * Keeps the tab of a command that another computer asked for away from this computer's own addresses, and with `sites`
 * its pages and questions on those.
 */
export type Fence = {
  around(tab: Tab): Promise<void>;
  /** How often something was kept back. */
  held(): number;
  /** Why the page could not go where it went. */
  refusal(): Refusal | null;
  /** Why the first of what was kept back after `held()` said `count` was. */
  since(count: number): Refusal | null;
  /** With sites: whether a question may take this step; one that may not is kept back. */
  mayGo?(address: string): boolean;
  /** Why the page may not stand where it stands, however it got there. */
  stands(address: string): Refusal | null;
};

export function makeFence(browser: Browser, sites: string[] | null = null): Fence {
  const kept: { why: Refusal; page: boolean }[] = [];
  const known = new Map<string, Promise<boolean>>();
  const unknown = new Set<string>();

  const look = async (host: string) => {
    if (isHere(host)) return false;
    const { at, own } = await browser.resolve(host);
    // A name nobody can look up is kept back: the browser might still find it.
    if (!at.length && !isAddress(host)) { unknown.add(host); return false; }
    return !isHere(host, own) && !at.some((one) => isHere(one, own));
  };
  const allows = async (address: string) => {
    if (/^(data|blob|about|chrome-error):/i.test(address)) return true;
    if (!/^(https?|wss?):/i.test(address) || !URL.canParse(address)) return false;
    const { hostname } = new URL(address);
    let answer = known.get(hostname);
    if (!answer) known.set(hostname, (answer = look(hostname)));
    return answer;
  };
  const keep = (address: string, page: boolean) => {
    const nameless = URL.canParse(address) && unknown.has(new URL(address).hostname);
    kept.push({ page, why: nameless ? refuse('failed', safe`${safeUrl(address)} is a name that cannot be looked up`) : ofThisComputer(address) });
  };

  const opens = (address: string) => /^(about|chrome-error):/i.test(address) || onSites(sites!, address.replace(/^blob:/i, ''));
  const away = (address: string) => { kept.push({ page: true, why: notOnSites(sites!, address) }); };
  const mayGo = (address: string) => {
    const may = opens(address);
    if (!may) away(address);
    return may;
  };

  return {
    around: (tab) => tab.guard(allows, keep, sites ? { opens, kept: away } : undefined),
    ...(sites ? { mayGo } : {}),
    stands: (address) => (!sites || opens(address) ? null : notOnSites(sites, address)),
    held: () => kept.length,
    refusal: () => kept.find((one) => one.page)?.why ?? null,
    since: (count) => kept[count]?.why ?? null,
  };
}
