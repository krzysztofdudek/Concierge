import { openPage, watch } from '../../browser/use-cases/watch.ts';
import { known, withTab, type Command } from '../../browser/use-cases/command.ts';
import { done, failed, isRefusal, refuse, type Outcome, type Refusal } from '../../shared/domain/refusal.ts';
import { safe, type Safe } from '../../shared/domain/secrets.ts';
import { isSignInUrl } from '../../shared/domain/signin.ts';

export async function check(command: Command, name: string, addresses: string[], waitMin?: number): Promise<Outcome> {
  const unknown = await known(command, name);
  if (unknown) return failed(unknown);
  const out: Safe[] = [];
  const result = await withTab(command, name, 'check', waitMin, async (tab): Promise<Refusal | null> => {
    let signedOut = 0;
    for (const address of addresses) {
      const seen = watch(tab);
      const stopped = await openPage(tab, address, seen);
      seen.stop();
      if (stopped && stopped.refused !== 'signed-out') return stopped;
      const no = !!stopped || isSignInUrl(tab.address()) || await tab.asksPassword();
      if (no) signedOut++;
      out.push(no ? safe`signed out  ${address}  -> ${tab.address()}` : safe`signed in   ${address}  ${await tab.title()}`);
    }
    return signedOut ? refuse('signed-out', safe`${signedOut} of ${addresses.length} led to a sign-in page`) : null;
  });
  return isRefusal(result) ? failed(result, out) : done(out);
}
