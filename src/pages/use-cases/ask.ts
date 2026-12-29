import { quietly, thrownBy } from '../../browser/use-cases/why.ts';
import { sameSite } from '../../browser/domain/site.ts';
import type { Heard } from '../../browser/ports/browser.ts';
import { call } from '../../browser/use-cases/call.ts';
import { known, withTab, type Command } from '../../browser/use-cases/command.ts';
import { makePace } from '../../browser/use-cases/pace.ts';
import { openPage, watch } from '../../browser/use-cases/watch.ts';
import { fault } from '../../shared/domain/fault.ts';
import { done, failed, isRefusal, refuse, type Outcome, type Refusal } from '../../shared/domain/refusal.ts';
import { safe, safeHtml, safeJson, safeText, safeUrl, sitesOnly, type Safe } from '../../shared/domain/secrets.ts';
import type { Results } from '../../shared/ports/results.ts';
import { ANOTHERS, click, holdOf } from './page.ts';
import { scrollThrough } from '../../browser/use-cases/scroll.ts';

export type Asking = { like?: string; click?: string[]; reads?: string[]; out?: string; wait?: number };

const TEXT = /json|text|xml|javascript/;

export async function ask(command: Command & { results: Results }, name: string, page: string, address: string, options: Asking): Promise<Outcome> {
  const unknown = await known(command, name);
  if (unknown) return failed(unknown);
  const { like, click: clicks = [], reads = [] } = options;
  const folder = await command.results.folder(`ask ${new URL(address).hostname}`, options.out);
  const got: string[] = [];
  const missing: Safe[] = [];
  const quiet = !!command.quiet;
  const asked = quiet
    ? { command: 'ask', profile: name, page: sitesOnly(page), address: sitesOnly(address), click: clicks.length, reads: reads.length }
    : { command: 'ask', profile: name, page: safeUrl(page), address: safeUrl(address), like: like && safeText(like), click: clicks, reads };
  const leave = () => folder.write('result.json', safeJson({ asked, got, missing: quiet ? missing.map(sitesOnly) : missing }));

  let result = await withTab(command, name, 'ask', options.wait, async (tab): Promise<Safe[] | Refusal> => {
    const sent: Heard[] = [];
    let others = false;
    const listened = tab.listen({ asked: (request) => { if (request.foreign) others = true; else sent.push(request); } });
    const seen = watch(tab);
    const hold = await holdOf(tab, reads);
    const pace = makePace(command.clock, command.say);
    try {
      let stopped = await openPage(tab, page, seen);
      if (!stopped) { await scrollThrough(tab); stopped = seen.refusal(); }
      for (const text of clicks) {
        if (stopped) break;
        hold.arm();
        stopped = (await click(tab, text)) ?? seen.refusal();
      }
      if (stopped) return stopped;
      for (const one of hold.held()) command.say(one.foreign ? safe`held back: ${ANOTHERS}` : safe`held back: ${one.method} ${quiet ? sitesOnly(one.address) : safeUrl(one.address)}`);
      const answer = await call({ tab, seen, sent, pace, fence: command.fence }, address, like === undefined ? { credentials: sameSite(tab.address(), address) ? 'include' : 'same-origin' } : { like });
      if ('no' in answer) return answer.no;
      const type = (answer.headers['content-type'] ?? '').split(';')[0] ?? '';
      if (answer.text && !TEXT.test(type)) return { ...refuse('failed', safe`the answer is ${type || 'of no named type'}, and "ask" takes text and JSON only: ${safeUrl(address)}`), hushed: safe`the answer is not text or JSON` };
      const content = type.includes('html') ? safeHtml(answer.text) : safeText(answer.text);
      got.push(await folder.write(type.includes('json') ? 'answer.json' : 'answer.txt', content));
      return [safe`${answer.status} ${type || '-'} ${safeUrl(answer.url)}`, content];
    } finally {
      pace.close();
      listened();
      if (others) missing.push(safe`what was asked for of a frame of another site`);
      missing.push(...seen.missing);
      seen.stop();
      await hold.stop();
    }
  }).catch(async (e: unknown) => {
    const why = await thrownBy(command, e);
    missing.unshift(why);
    await leave();
    command.say(safe`written: ${folder.path}`);
    throw fault(why);
  });

  if (isRefusal(result)) {
    result = await quietly(command, result);
    missing.unshift(result.why);
  }
  if (command.barred) { await folder.takeBack(); got.length = 0; }
  await leave();
  const err = [safe`written: ${folder.path}`];
  return isRefusal(result) ? failed(result, [], err) : done(result, err);
}
