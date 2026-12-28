import { refuse, type Refusal } from '../../shared/domain/refusal.ts';
import { safe, sitesOnly, type Safe } from '../../shared/domain/secrets.ts';
import { isSignInUrl } from '../../shared/domain/signin.ts';

/** So many 403 that a script takes, one after the other, end the run all the same. */
export const MOST_FORBIDDEN = 3;

export function refusalOf(status: number, header: string | null, address: string): string | null {
  if (status === 401 || status === 403 || status === 429) return `${status}`;
  if (header === 'challenge') return 'a challenge';
  if (URL.canParse(address) && /captcha|^\/sorry\//i.test(new URL(address).pathname)) return 'a captcha';
  return null;
}

/** What a page that was opened ended in: nothing when it is fine, else signed out or refused. */
export function judge(asked: string, final: string, status: number | null, header: string | null = null): Refusal | null {
  const signedOut = (why: Safe, said = safe`signed out of ${sitesOnly(asked)}: sign in again`): Refusal => ({ ...refuse('signed-out', why), hushed: said });
  if (isSignInUrl(final) && !isSignInUrl(asked)) return signedOut(safe`signed out: ${asked} leads to the sign-in page ${final}`);
  const refusal = status === null ? null : refusalOf(status, header, final);
  if (!refusal) return null;
  if (isSignInUrl(final) && refusal === '401') return signedOut(safe`signed out: ${final} answered 401`, safe`signed out of ${sitesOnly(asked)} (401): sign in again`);
  return refused(refusal, final);
}

export const refused = (what: string, address: string): Refusal => ({
  ...refuse('refused', safe`the page refused (${what}): ${address}. Stopped, no second try.`),
  hushed: safe`the page refused (${what}): ${sitesOnly(address)}. Stopped, no second try.`,
});

/** What the answer to a request that a page sends by itself means: a 429 of its own site ends the run, a 401 or 403 is missing material. */
export function judgeOwn(site: string | null, address: string, status: number): { refusal?: Refusal; missing?: Safe } {
  if (site === null || !URL.canParse(address) || new URL(address).origin !== site) return {};
  if (status === 429) return { refusal: refused('429 to its own request', address) };
  if (status === 401 || status === 403) return { missing: safe`${address} answered ${status}` };
  return {};
}

/** Said with a refusal: whether the browser had a window. */
export function windowNote(refusal: Refusal, window: boolean, name: string): Refusal {
  if (refusal.refused !== 'refused' || refusal.noNote) return refusal;
  const note = window
    ? safe`It refused the browser with a window too.`
    : safe`It refused a browser without a window; the profile can keep a visible one ("profiles": {"${name}": {"window": true}} in config.json).`;
  const noted = refuse('refused', safe`${refusal.why} ${note}`);
  return refusal.hushed ? { ...noted, hushed: safe`${refusal.hushed} ${note}` } : noted;
}
