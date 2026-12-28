import { refusalOf, refused } from '../../browser/domain/answer.ts';
import type { Heard, Tab } from '../../browser/ports/browser.ts';
import { known, withTab, type Command } from '../../browser/use-cases/command.ts';
import type { Turn } from '../../browser/use-cases/turn.ts';
import { watch, type Watch } from '../../browser/use-cases/watch.ts';
import { folderLabel, isPlainName } from '../../shared/domain/names.ts';
import { done, failed, isRefusal, refuse, type Outcome, type Refusal } from '../../shared/domain/refusal.ts';
import { asItIs, safe, safeJson, safeText, safeUrl, type Safe } from '../../shared/domain/secrets.ts';
import { isSignInUrl } from '../../shared/domain/signin.ts';
import { stop } from '../../shared/domain/stop.ts';
import { fault } from '../../shared/domain/fault.ts';
import type { ResultFolder, Results } from '../../shared/ports/results.ts';
import { copyable } from '../domain/headers.ts';
import type { Library } from '../ports/library.ts';

export type Run = { args: Record<string, unknown>; out?: string; wait?: number };

type CallOptions = { like?: string; method?: string; headers?: Record<string, string>; body?: unknown; reads?: boolean; credentials?: 'include' | 'same-origin' };

type Kept = { got: unknown[]; missing: unknown[]; log: Safe[]; writes: Promise<unknown>[]; unsaved: Refusal[] };

export async function run(command: Command & { results: Results; library: Library }, name: string, script: string, options: Run): Promise<Outcome> {
  const loaded = await command.library.load(script);
  if ('missing' in loaded) return failed(refuse('wrong', safe`there is no ${loaded.missing}`));
  const unknown = await known(command, name);
  if (unknown) return failed(unknown);
  const folder = await command.results.folder(folderLabel(script.split('/').pop() ?? script), options.out);
  const kept: Kept = { got: [], missing: [], log: [], writes: [], unsaved: [] };
  let returned: unknown;
  const asked = { command: 'run', profile: name, script, args: options.args };
  const leave = () => folder.write('result.json', safeJson({ asked, got: kept.got, missing: kept.missing, returned: plain(returned), log: kept.log }));

  const ran = 'broken' in loaded ? refuse('failed', safe`${loaded.broken}`) : await withTab(command, name, `run ${script}`, options.wait, async (tab, turn): Promise<Refusal | null> => {
    const sent: Heard[] = [];
    const listened = tab.listen({ asked: (request) => sent.push(request) });
    const seen = watch(tab);
    const tools = toolsOf({ tab, turn, seen, sent, folder, kept, say: command.say });
    try {
      returned = await loaded.run({ page: tab.scriptPage(), ...tools.tools, args: options.args });
      return tools.stopped();
    } catch (e) {
      // Whatever a script of the person throws is a script that threw; `stop` carries its own refusal.
      return tools.stopped() ?? refuse('failed', safe`${String((e as Error).message ?? e)}`);
    } finally {
      listened();
      kept.missing.push(...seen.missing);
      seen.stop();
    }
  }).catch(async (e: unknown) => {
    const why = safeText(String((e as Error).message ?? e));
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

type Given = { tab: Tab; turn: Turn; seen: Watch; sent: Heard[]; folder: ResultFolder; kept: Kept; say(line: Safe): void };

function toolsOf({ tab, turn, seen, sent, folder, kept, say }: Given) {
  let refusal: Refusal | null = null;
  const stopped = () => refusal ?? seen.refusal();
  const check = () => { const now = stopped(); if (now) throw stop(now); };
  const end = (why: Refusal): never => { refusal = why; throw stop(why); };
  const fails = (why: Safe): never => { throw stop(refuse('failed', why)); };

  async function call(url: string, { like, method = 'GET', headers = {}, body, reads = false, credentials }: CallOptions = {}) {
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
    const answer = await tab.ask({ address, method: verb, headers: sends, ...(text === undefined ? {} : { body: text }), ...how });
    if (!answer.came) return fails(safe`${address} could not be asked: ${answer.why}`);
    kept.got.push({ call: safeUrl(address), method: verb, status: answer.status });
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
        kept.unsaved.push(refuse('failed', safe`"${name}" could not be saved: ${String((e as Error).message ?? e)}`));
      }));
      return written;
    },
    log(text: unknown) {
      const line = safeText(text);
      kept.log.push(line);
      say(line);
    },
  };
  return { tools, stopped };
}
