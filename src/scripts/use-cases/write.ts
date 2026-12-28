// A change of a page in two steps: a plan that only reads, and, after the person's yes to exactly its words, the change.
import { quietly, thrownBy } from '../../browser/use-cases/why.ts';
import { profileOfFolder } from '../../browser/use-cases/area.ts';
import type { Areas } from '../../browser/ports/areas.ts';
import { known, withTab, type Beside, type Command } from '../../browser/use-cases/command.ts';
import { makePace, type Pace } from '../../browser/use-cases/pace.ts';
import type { Turn } from '../../browser/use-cases/turn.ts';
import type { Tab } from '../../browser/ports/browser.ts';
import { MOST } from '../../browser/domain/pace.ts';
import { fault } from '../../shared/domain/fault.ts';
import { folderLabel } from '../../shared/domain/names.ts';
import { failed, isRefusal, refuse, told, type Outcome, type Refusal } from '../../shared/domain/refusal.ts';
import { asItIs, safe, safeJson, type Safe } from '../../shared/domain/secrets.ts';
import type { ResultFolder, Results } from '../../shared/ports/results.ts';
import type { Library, Writer } from '../ports/library.ts';
import type { Memory } from '../ports/memory.ts';
import type { Plans } from '../ports/plans.ts';
import { differences, planned, type Plan } from '../domain/plan.ts';
import { alone } from './alone.ts';
import { argsBy, drive, gotBy, keptOf, nothingKept, plainText, type Kept } from './tools.ts';

export type Writing = { args: Record<string, unknown>; out?: string; wait?: number; most?: number };

export type Writes = Command & { results: Results; library: Library; areas: Areas; memory: Memory; plans: Plans; folder: string };

/** `file(path)` in `plan`: a file that goes out, which Concierge names itself. */
class Outgoing {
  path: string;
  constructor(path: string) { this.path = path; }
}

type Made = { what: string[]; before: unknown; files: Plan['files'] };

/** Runs `plan`, held to reading, and turns what it gives into the words the person says yes to. */
async function makePlan(command: Writes, writer: Writer, from: string, given: { tab: Tab; turn: Turn; beside: Beside; pace: Pace; most: number; folder: ResultFolder; kept: Kept }, store: Awaited<ReturnType<typeof keptOf>>, args: Record<string, unknown>): Promise<Made | Refusal> {
  const { refusal, returned } = await drive({ command, ...given, keeping: store.keeping }, (tools) => writer.plan({ ...tools, memory: structuredClone(store.memory), args, file: (path: string) => new Outgoing(path) }));
  if (refusal) return refusal;
  const { what, before = null } = (returned ?? {}) as { what?: unknown; before?: unknown };
  const sentences = what === undefined ? [] : [what].flat();
  if (!sentences.length || !sentences.every((one) => one instanceof Outgoing || (typeof one === 'string' && one !== ''))) return told('failed', safe`plan has to give "what": the sentences that the person says yes to`);
  const words: string[] = [];
  const files: Plan['files'] = [];
  for (const one of sentences as (string | Outgoing)[]) {
    if (typeof one === 'string') { words.push(one); continue; }
    const read = await command.plans.file(from, one.path);
    if (!read) return { ...refuse('failed', safe`the file ${one.path} cannot be read`), hushed: safe`a file of the plan cannot be read` };
    files.push({ path: read.path, sha256: read.sha256 });
    words.push(`the file "${read.path.split('/').pop()}", ${read.bytes.length} bytes, SHA-256 ${read.sha256.slice(0, 16)}`);
  }
  const plain = plainText(before);
  if (plain === null) return told('failed', safe`"before" of plan is not plain data`);
  return { what: words, before: JSON.parse(plain), files };
}

const lines = (words: readonly string[]) => words.map((one) => `  ${one.replaceAll('\n', '\n  ')}`).join('\n');

type Given = { tab: Tab; turn: Turn; beside: Beside; pace: Pace; folder: ResultFolder; kept: Kept };

/**
 * What both steps share: the turns of the script and of the browser, the folder of results, the pace and `result.json`.
 * `work` runs in the turn, and `broke` after what was thrown.
 */
function inTab(command: Writes, profile: string, script: string, lies: string, wait: number | undefined, folder: ResultFolder, asked: unknown) {
  const kept = nothingKept();
  const pace = makePace(command.clock, command.say);
  const leave = () => folder.write('result.json', safeJson({ asked, requests: { ...kept.requests, waited: pace.waited() }, sites: [...kept.sites], got: gotBy(kept, command.quiet), missing: kept.missing, log: kept.log }));
  const run = <T>(work: (given: Given) => Promise<T>, broke: () => Promise<unknown>) => alone(command, profile, lies, `write ${script}`, wait, (left) => withTab(command, profile, `write ${script}`, left, async (tab, turn, beside) => {
    try { return await work({ tab, turn, beside, pace, folder, kept }); } finally { pace.close(); }
  })).catch(async (e: unknown) => {
    const why = await thrownBy(command, e);
    kept.missing.unshift(why);
    await broke();
    command.say(safe`written: ${folder.path}`);
    throw fault(why);
  });
  return { kept, leave, run };
}

const holdsPlan = (folder: string): Refusal => refuse('wrong', safe`the folder ${folder} already holds a plan; name another with --out`);

/** The first step: nothing changes. */
export async function write(command: Writes, given: string | null, script: string, options: Writing): Promise<Outcome> {
  const name = given ?? await profileOfFolder(command);
  if (isRefusal(name)) return failed(name);
  const unknown = await known(command, name);
  if (unknown) return failed(unknown);
  const loaded = await command.library.writer(script, name);
  if ('missing' in loaded) return failed(refuse('wrong', safe`"${script}" changes no page: there is no ${loaded.missing}`));
  if ('broken' in loaded) return failed({ ...refuse('failed', safe`${loaded.broken}`), hushed: safe`the script did not load` });
  const folder = await command.results.folder(folderLabel(script.split('/').pop() ?? script), options.out);
  if (options.out !== undefined && await command.plans.load(folder.path)) return failed(holdsPlan(folder.path));
  const asked = { command: 'write', step: 'plan', profile: name, script, args: argsBy(options.args, command.quiet) };
  const at = inTab(command, name, script, loaded.folder, options.wait, folder, asked);
  let saved = false;
  /** Another plan may have come into the folder meanwhile; then its results stay. */
  const leave = async () => { if (saved || !(await command.plans.load(folder.path))) await at.leave(); };

  let result = await at.run(async (given): Promise<{ out: Safe[] } | Refusal> => {
    const store = await keptOf(command.memory, name, loaded.folder);
    const made = await makePlan(command, loaded.writer, command.folder, { ...given, most: options.most ?? MOST }, store, options.args);
    if (isRefusal(made)) return made;
    saved = await command.plans.save(folder.path, `${JSON.stringify({ profile: name, script: loaded.folder, args: options.args, from: command.folder, most: options.most, ...made } satisfies Plan, null, 2)}\n`);
    if (!saved) return holdsPlan(folder.path);
    const before = await folder.write('before.json', asItIs(`${JSON.stringify(made.before, null, 2)}\n`));
    return {
      out: [asItIs(`this would change the page:\n${lines(made.what)}\nbefore:  ${before}\nNothing is changed. After the person's yes to exactly this: concierge write --yes "${folder.path}"`)],
    };
  }, leave);
  await Promise.all(at.kept.writes);
  if (isRefusal(result)) {
    result = await quietly(command, result);
    at.kept.missing.unshift(result.why);
  }
  await leave();
  if (isRefusal(result)) return failed(result, [safe`${folder.path}`]);
  // Nothing is done yet, so that no program takes it for done.
  return { out: result.out, err: [], ends: 'failed' };
}

/** The second step, after the person's yes. */
export async function confirm(command: Writes, from: string, wait: number | undefined): Promise<Outcome> {
  const saved = await command.plans.load(from);
  const plan = saved && planned(saved.text);
  if (!saved || !plan) return failed(refuse('wrong', safe`there is no plan in ${from}; "concierge write" makes one`));
  const spent = refuse('wrong', safe`this plan was used: a plan works once. "concierge write" makes a new one`);
  if (saved.used) return failed(spent);
  const { profile: name, script, args } = plan;
  const unknown = await known(command, name);
  if (unknown) return failed(unknown);
  const loaded = await command.library.writer(script, name);
  if ('missing' in loaded) return failed(refuse('wrong', safe`there is no ${loaded.missing}`));
  if ('broken' in loaded) return failed({ ...refuse('failed', safe`${loaded.broken}`), hushed: safe`the script did not load` });
  const folder = await command.results.folder(folderLabel(script.split('/').pop() ?? script), saved.folder);
  const asked = { command: 'write', step: 'change', profile: name, script, args: argsBy(args, command.quiet) };
  const at = inTab(command, name, script, loaded.folder, wait, folder, asked);
  const done: unknown[] = [];
  let writing: Promise<unknown> = Promise.resolve();
  /** This yes has the plan; until then another may, and the results are its. */
  let claimed = false;
  let changing = false;

  const writer = loaded.writer;
  async function change(given: Given, store: Awaited<ReturnType<typeof keptOf>>): Promise<{ out: Safe[] } | Refusal> {
    const most = plan!.most ?? MOST;
    const now = await makePlan(command, writer, plan!.from, { ...given, most }, store, args);
    if (isRefusal(now)) return now;
    const differs = differences(plan!, now);
    if (differs.length) {
      // The yes was to other words, also should the page go back to them.
      claimed = await command.plans.use(saved!.folder);
      if (!claimed) return spent;
      await folder.write('before-now.json', asItIs(`${JSON.stringify(now.before, null, 2)}\n`));
      command.say(asItIs(lines(differs)));
      return told('failed', safe`it is not as it was planned, so nothing is changed; "concierge write" makes a new plan`);
    }
    claimed = await command.plans.use(saved!.folder);
    if (!claimed) return spent;
    // Said before the change begins: a command that is killed now leaves this behind.
    await folder.write('result.json', safeJson({ asked, missing: ['the change has begun and nobody knows yet how it ended: look at the page; done.json names what was done'] }));
    changing = true;
    const { refusal, returned } = await drive({ command, ...given, most, keeping: store.keeping, changes: true }, (tools) => writer.change({
      ...tools,
      memory: store.memory,
      args,
      /** The bytes of a file that the plan named; nothing when it is another one by now. */
      file: async (path: string) => {
        const read = await command.plans.file(plan!.from, path);
        return read && plan!.files.some((one) => one.path === read.path && one.sha256 === read.sha256) ? read.bytes : undefined;
      },
      done: async (entry: unknown) => {
        done.push(entry);
        // One after the other, so that an earlier list never comes after a later one.
        writing = writing.then(() => given.folder.write('done.json', asItIs(`${JSON.stringify(done, null, 2)}\n`)));
        given.kept.writes.push(writing);
        await writing;
      },
    }));
    if (refusal) return refusal;
    const said = returned === undefined || returned === null ? [] : [returned].flat().map((one) => (typeof one === 'string' ? one : plainText(one) ?? ''));
    return { out: [asItIs(said.length ? `changed: ${said.join('\n  ')}` : 'changed')] };
  }
  const result = await at.run(async (given): Promise<{ out: Safe[] } | Refusal> => {
    // Another yes may have used it while this one waited for its turn.
    if ((await command.plans.load(saved.folder))?.used) return spent;
    const store = await keptOf(command.memory, name, loaded.folder);
    const outcome = await change(given, store);
    await Promise.all(at.kept.writes);
    let ended = (at.kept.unsaved[0] as Refusal | undefined) ?? outcome;
    if (!isRefusal(ended)) ended = (await store.remember()) ?? ended;
    if (ended === spent) return ended;
    if (isRefusal(ended)) {
      ended = await quietly(command, ended);
      at.kept.missing.unshift(ended.why);
      if (changing) at.kept.missing.push(safe`the change was begun: nobody knows how much of it arrived, so look at the page; done.json names what was done`);
    }
    await at.leave();
    return ended;
  }, async () => { if (claimed) await at.leave(); });
  return isRefusal(result) ? failed(result, [safe`${folder.path}`]) : { out: result.out, err: [] };
}
