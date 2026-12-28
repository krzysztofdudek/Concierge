import { profileOfFolder } from '../../browser/use-cases/area.ts';
import type { Areas } from '../../browser/ports/areas.ts';
import type { Fence } from '../../browser/use-cases/fence.ts';
import { call, type CallOptions } from '../../browser/use-cases/call.ts';
import type { Heard, Tab } from '../../browser/ports/browser.ts';
import { known, withTab, type Command } from '../../browser/use-cases/command.ts';
import type { Turn } from '../../browser/use-cases/turn.ts';
import { makePace, type Pace } from '../../browser/use-cases/pace.ts';
import { MOST } from '../../browser/domain/pace.ts';
import { watch, type Watch } from '../../browser/use-cases/watch.ts';
import { leadsAway } from '../../shared/domain/address.ts';
import { folderLabel, isPlainName } from '../../shared/domain/names.ts';
import { done, failed, firstLine, isRefusal, refuse, type Outcome, type Refusal } from '../../shared/domain/refusal.ts';
import { asItIs, safe, safeJson, safeText, safeUrl, type Safe } from '../../shared/domain/secrets.ts';
import { stop } from '../../shared/domain/stop.ts';
import { fault } from '../../shared/domain/fault.ts';
import type { ResultFolder, Results } from '../../shared/ports/results.ts';
import type { Library } from '../ports/library.ts';

export type Run = { args: Record<string, unknown>; out?: string; wait?: number; most?: number };

type Sent = { sent: number; sites: Record<string, number> };
type Kept = { requests: Sent; got: unknown[]; missing: unknown[]; log: Safe[]; writes: Promise<unknown>[]; unsaved: Refusal[] };

export async function run(command: Command & { results: Results; library: Library; areas: Areas; folder: string }, given: string | null, script: string, options: Run): Promise<Outcome> {
  const name = given ?? await profileOfFolder(command);
  if (isRefusal(name)) return failed(name);
  const unknown = await known(command, name);
  if (unknown) return failed(unknown);
  const loaded = await command.library.load(script, name, !!command.fence);
  if ('outside' in loaded) return failed(refuse('wrong', safe`"${script}" is a link that leads out of the folder of scripts, so another computer does not run it`));
  if ('missing' in loaded) {
    const alone = safe`"${script}" is no learned script ("concierge scripts" lists them); for a profile it is "concierge run <profile> <script>"`;
    const missing = command.fence ? safe`there is no script "${script}" in the folder of "${name}" on ‹computer›` : safe`there is no ${loaded.missing}`;
    return failed(refuse('wrong', given === null ? alone : missing));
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
    const tools = toolsOf({ tab, turn, seen, sent, folder, kept, say: command.say, pace, most: options.most ?? MOST, fence: command.fence });
    try {
      // A script may wait for something of its own, which nothing would ever end once its tab is gone.
      // A command that is being stopped closes the tab itself, and ends by its own way.
      const lost = tab.gone().then(() => (command.stopping ? new Promise<never>(() => {}) : tools.lose()));
      returned = await Promise.race([loaded.run({ page: tab.scriptPage(), ...tools.tools, args: options.args }), lost]);
      return tools.stopped() ?? leadsAway(tab.address());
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

type Given = { tab: Tab; turn: Turn; seen: Watch; sent: Heard[]; folder: ResultFolder; kept: Kept; say(line: Safe): void; pace: Pace; most: number; fence: Fence | undefined };

function toolsOf({ tab, turn, seen, sent, folder, kept, say, pace, most, fence }: Given) {
  let refusal: Refusal | null = null;
  const stopped = () => refusal ?? seen.refusal();
  const check = () => { const now = stopped(); if (now) throw stop(now); };
  const end = (why: Refusal): never => { refusal = why; throw stop(why); };
  const fails = (why: Safe): never => { throw stop(refuse('failed', why)); };

  const sending = (address: string) => {
    // A call that stood in line may find the run ended.
    check();
    if (kept.requests.sent >= most) end(refuse('failed', safe`the run sent ${most} requests, the most it may; --most <n> raises it`));
    const site = new URL(address).origin;
    kept.requests.sent++;
    kept.requests.sites[site] = (kept.requests.sites[site] ?? 0) + 1;
  };
  const came = (address: string, method: string, status: number) => { kept.got.push({ call: safeUrl(address), method, status }); };

  async function ask(url: string, options?: CallOptions) {
    check();
    const got = await call({ tab, seen, sent, pace, fence, sending, came }, url, options);
    if ('no' in got) {
      if (got.ends) return end(got.no);
      throw stop(got.no);
    }
    const { status, headers, url: at, text } = got;
    return { status, headers, url: at, text, ok: status >= 200 && status < 300, json: () => JSON.parse(text) };
  }

  const tools = {
    call: ask,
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
