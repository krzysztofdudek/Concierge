import { quietly, thrownBy } from '../../browser/use-cases/why.ts';
import type { Heard, Tab } from '../../browser/ports/browser.ts';
import { openPage, watch } from '../../browser/use-cases/watch.ts';
import { known, withTab, type Command } from '../../browser/use-cases/command.ts';
import { fault } from '../../shared/domain/fault.ts';
import { done, failed, isRefusal, type Outcome, type Refusal } from '../../shared/domain/refusal.ts';
import { safe, safeBody, safeHtml, safeJson, safeText, safeUrl, sitesOnly, type Safe } from '../../shared/domain/secrets.ts';
import type { Results } from '../../shared/ports/results.ts';
import { click, holdOf } from './page.ts';
import { scrollThrough } from '../../browser/use-cases/scroll.ts';

export type Requests = { match?: string; click?: string[]; reads?: string[]; out?: string; wait?: number };

type Entry = { method: string; address: Safe; status: number | string | null; type: string; headers: string[]; body: Safe | ''; start: string };

export async function requests(command: Command & { results: Results }, name: string, address: string, options: Requests): Promise<Outcome> {
  const unknown = await known(command, name);
  if (unknown) return failed(unknown);
  const { match, click: clicks = [], reads = [] } = options;
  const entries = new Map<number, Entry>();
  const missing: Safe[] = [];
  const quiet = !!command.quiet;
  const asked = quiet
    ? { command: 'requests', profile: name, url: sitesOnly(address), click: clicks.length, reads: reads.length }
    : { command: 'requests', profile: name, url: safeUrl(address), match: match && safeText(match), click: clicks, reads };
  let others = false;
  const lacks = () => (quiet ? missing.map(sitesOnly) : missing);

  let result = await withTab(command, name, 'requests', options.wait, async (tab): Promise<Refusal | null> => {
    const answers: Promise<void>[] = [];
    const stop = listen(tab, entries, answers, match, () => { others = true; });
    const seen = watch(tab);
    const hold = await holdOf(tab, reads);
    try {
      let stopped = await openPage(tab, address, seen);
      if (!stopped) { await scrollThrough(tab); stopped = seen.refusal(); }
      for (const text of clicks) {
        if (stopped) break;
        hold.arm();
        stopped = (await click(tab, text)) ?? seen.refusal();
      }
      await Promise.all(answers);
      for (const one of hold.held()) { const entry = entries.get(one.id); if (entry) entry.status = 'held back'; }
      return stopped;
    } finally {
      stop();
      if (others) missing.push(safe`what was asked for of a frame of another site`);
      missing.push(...seen.missing);
      seen.stop();
      await hold.stop();
    }
  }).catch(async (e: unknown) => {
    const why = await thrownBy(command, e);
    const left = await command.results.folder(`requests ${new URL(address).hostname}`, options.out);
    await left.write('result.json', safeJson({ asked, got: [], missing: [why, ...lacks()] }));
    command.say(safe`written: ${left.path}`);
    throw fault(why);
  });

  if (isRefusal(result)) result = await quietly(command, result);
  const list = [...entries.values()];
  const out = list.flatMap((r) => [
    safe`${r.method} ${r.status ?? '-'} ${r.type || '-'} ${r.address}\n    headers: ${r.headers.join(', ')}`,
    ...(r.body ? [safe`    body: ${r.body}`] : []),
    ...(r.start ? [safe`    ${r.start}`] : []),
  ]);
  const folder = await command.results.folder(`requests ${new URL(address).hostname}`, options.out);
  await folder.write('requests.json', safeJson(quiet
    ? list.map(({ method, address: to, status, type, headers }) => ({ method, site: sitesOnly(to), status, type, headers }))
    : list));
  await folder.write('result.json', safeJson({ asked, got: ['requests.json'], missing: [...(isRefusal(result) ? [result.why] : []), ...lacks()] }));
  const err = [safe`written: ${folder.path}`];
  return isRefusal(result) ? failed(result, out, err) : done(out, err);
}

function listen(tab: Tab, entries: Map<number, Entry>, answers: Promise<void>[], match: string | undefined, another: () => void) {
  return tab.listen({
    asked(request: Heard) {
      if (request.foreign) return another();
      if (request.dull || (match && !request.address.includes(match))) return;
      const sends = request.method !== 'GET' && request.method !== 'HEAD';
      entries.set(request.id, {
        method: request.method, address: safeUrl(request.address), status: null, type: '', headers: request.headerNames(), start: '',
        body: sends ? safeText(safeBody(request.body() ?? '').slice(0, 500)) : '',
      });
    },
    answered(answer) {
      const entry = entries.get(answer.id);
      if (!entry) return;
      entry.status = answer.status;
      entry.type = answer.type;
      answers.push((async () => {
        entry.headers = Object.keys(await answer.headers());
        if (!/json|text|xml|javascript/.test(answer.type)) return;
        const body = await answer.text();
        entry.start = (answer.type.includes('html') ? safeHtml(body) : safeText(body)).replace(/\s+/g, ' ').slice(0, 200);
      })().catch(() => { /* the answer of a redirect, or of a tab that moved on, has no body to show */ }));
    },
  });
}
