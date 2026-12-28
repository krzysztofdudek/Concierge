import { profileOfFolder } from '../../browser/use-cases/area.ts';
import type { Areas } from '../../browser/ports/areas.ts';
import { refusalOf, refused } from '../../browser/domain/answer.ts';
import type { Heard, Tab } from '../../browser/ports/browser.ts';
import { known, withTab, type Command } from '../../browser/use-cases/command.ts';
import type { Turn } from '../../browser/use-cases/turn.ts';
import { makePace, type Pace } from '../../browser/use-cases/pace.ts';
import { MOST } from '../../browser/domain/pace.ts';
import { watch, type Watch } from '../../browser/use-cases/watch.ts';
import { folderLabel, isPlainName } from '../../shared/domain/names.ts';
import { done, failed, firstLine, isRefusal, refuse, type Outcome, type Refusal } from '../../shared/domain/refusal.ts';
import { asItIs, safe, safeJson, safeText, safeUrl, type Safe } from '../../shared/domain/secrets.ts';
import { isSignInUrl } from '../../shared/domain/signin.ts';
import { stop } from '../../shared/domain/stop.ts';
import { fault } from '../../shared/domain/fault.ts';
import type { ResultFolder, Results } from '../../shared/ports/results.ts';
import { copyable } from '../domain/headers.ts';
import type { Library } from '../ports/library.ts';

export type Run = { args: Record<string, unknown>; out?: string; wait?: number; most?: number };

type CallOptions = { like?: string; method?: string; headers?: Record<string, string>; body?: unknown; reads?: boolean; credentials?: 'include' | 'same-origin'; pause?: number };

type Sent = { sent: number; sites: Record<string, number> };
type Kept = { requests: Sent; got: unknown[]; missing: unknown[]; log: Safe[]; writes: Promise<unknown>[]; unsaved: Refusal[] };

export async function run(command: Command & { results: Results; library: Library; areas: Areas; folder: string }, given: string | null, script: string, options: Run): Promise<Outcome> {
  const name = given ?? await profileOfFolder(command);
  if (isRefusal(name)) return failed(name);
  const unknown = await known(command, name);
  if (unknown) return failed(unknown);
  const loaded = await command.library.load(script, name);
  if ('missing' in loaded) {
    const alone = safe`"${script}" is no learned script ("concierge scripts" lists them); for a profile it is "concierge run <profile> <script>"`;
    return failed(refuse('wrong', given === null ? alone : safe`there is no ${loaded.missing}`));
  }
  const folder = await command.results.folder(folderLabel(script.split('/').pop() ?? script), options.out);
  const kept: Kept = { requests: { sent: 0, sites: {} }, got: [], missing: [], log: [], writes: [], unsaved: [] };
  let returned: unknown;
  const asked = { command: 'run', profile: name, script, args: options.args };
  const pace = makePace(command.clock, command.say);
  const leave = () => folder.write('result.json', safeJson({ asked, requests: { ...kept.requests, waited: pace.waited() }, got: kept.got, missing: kept.missing, returned: plain(returned), log: kept.log }));

  const ran = 'broken' in loaded ? refuse('failed', safe`${loaded.broken}`) : await withTab(command, name, `run ${script}`, options.wait, async (tab, turn): Promise<Refusal | null> => {
    const sent: Heard[] = [];
    const listened = tab.listen({ asked: (request) => sent.push(request) });
    const seen = watch(tab);
    const tools = toolsOf({ tab, turn, seen, sent, folder, kept, say: command.say, pace, most: options.most ?? MOST });
    try {
      // A script may wait for something of its own, which nothing would ever end once its tab is gone.
      // A command that is being stopped closes the tab itself, and ends by its own way.
      const lost = tab.gone().then(() => (command.stopping ? new Promise<never>(() => {}) : tools.lose()));
      returned = await Promise.race([loaded.run({ page: tab.scriptPage(), ...tools.tools, args: options.args }), lost]);
      return tools.stopped();
    } catch (e) {
      // Whatever a script of the person throws is a script that threw; `stop` carries its own refusal.
      return tools.stopped() ?? refuse('failed', safe`${firstLine(e)}`);
    } finally {
      pace.close();
      listened();
      kept.missing.push(...seen.missing);
      seen.stop();
    }
  }).catch(async (e: unknown) => {
    const why = safeText(firstLine(e));
    kept.missing.unshift(why);
    await leave();
    command.say(safe`written: ${folder.path}`);
    throw fault(why);
  });

  await Promise.all(kept.writes);
  // A file that could not be saved is what the run did not do, whatever else the script did after it.
  const result = kept.unsaved[0] ?? ran;
  const missing = (returned as { missing?: unknown } | null | undefined)?.missing;
  if (Array.isArray(missing)) kept.missing.push(...missing);
  if (isRefusal(result)) kept.missing.unshift(result.why);
  await leave();
  const out = [safe`${folder.path}`];
  return isRefusal(result) ? failed(result, out) : done(out);
}

function plain(returned: unknown): unknown {
  if (returned === undefined) return undefined;
  try { return JSON.parse(JSON.stringify(returned)); } catch {
    return 'what the script returned is not JSON'; // said in result.json, which must still be written
  }
}

type Given = { tab: Tab; turn: Turn; seen: Watch; sent: Heard[]; folder: ResultFolder; kept: Kept; say(line: Safe): void; pace: Pace; most: number };

function toolsOf({ tab, turn, seen, sent, folder, kept, say, pace, most }: Given) {
  let refusal: Refusal | null = null;
  const stopped = () => refusal ?? seen.refusal();
  const check = () => { const now = stopped(); if (now) throw stop(now); };
  const end = (why: Refusal): never => { refusal = why; throw stop(why); };
  const fails = (why: Safe): never => { throw stop(refuse('failed', why)); };

  async function call(url: string, { like, method = 'GET', headers = {}, body, reads = false, credentials, pause }: CallOptions = {}) {
    check();
    const verb = method.toUpperCase();
    if (verb !== 'GET' && verb !== 'HEAD' && reads !== true) return end(refuse('failed', safe`call only reads: ${verb} needs reads: true, which says that it changes nothing`));
    const address = new URL(url, tab.address()).href;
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
    const site = new URL(address).origin;
    const answer = await pace.ask(address, pause, async () => {
      // A call that stood in line may find the run ended.
      check();
      if (kept.requests.sent >= most) return end(refuse('failed', safe`the run sent ${most} requests, the most it may; --most <n> raises it`));
      kept.requests.sent++;
      kept.requests.sites[site] = (kept.requests.sites[site] ?? 0) + 1;
      const answered = seen.asks(address);
      let status: number | null = null;
      const got = await tab.ask(question).then((one) => { status = one.came ? one.status : null; return one; }).finally(() => answered(status));
      if (got.came) kept.got.push({ call: safeUrl(address), method: verb, status: got.status });
      return got;
    }, (got) => (got.came ? { status: got.status, retryAfter: got.headers['retry-after'] ?? seen.retryAfter(address) } : null));
    if ('no' in answer) return end(answer.no);
    if (!answer.came) return fails(safe`${address} could not be asked: ${answer.why}`);
    const no = refusalOf(answer.status, answer.headers['cf-mitigated'] ?? null, answer.address);
    if (isSignInUrl(answer.address) && !isSignInUrl(address)) return end(refuse('signed-out', safe`signed out: ${address} leads to the sign-in page ${answer.address}`));
    if (no) return end(refused(no, address));
    const { status, headers: got, text: content } = answer;
    return { status, headers: got, url: answer.address, text: content, ok: status >= 200 && status < 300, json: () => JSON.parse(content) };
  }

  const tools = {
    call,
    async step() {
      check();
      await turn.yield();
    },
    save(name: string, data: unknown) {
      check();
      if (!isPlainName(name)) return fails(safe`"${name}" is not a plain file name`);
      const content = typeof data === 'string' || data instanceof Uint8Array ? data : `${JSON.stringify(data, null, 2)}\n`;
      kept.got.push({ file: name });
      // A script need not wait for it: the run does.
      const written = folder.write(name, asItIs(content));
      kept.writes.push(written.then(() => {}, (e: unknown) => {
        // Told as a refusal of the run; a script that awaits it gets it thrown too.
        kept.unsaved.push(refuse('failed', safe`"${name}" could not be saved: ${firstLine(e)}`));
      }));
      return written;
    },
    log(text: unknown) {
      const line = safeText(text);
      kept.log.push(line);
      say(line);
    },
  };
  /** What the script still does after this goes nowhere. */
  const lose = () => {
    refusal ??= seen.refusal() ?? refuse('failed', safe`the tab of the script is gone: it, its window or the browser was closed while the script ran`);
  };
  return { tools, stopped, lose };
}
