import { quietly, thrownBy } from '../../browser/use-cases/why.ts';
import { profileOfFolder } from '../../browser/use-cases/area.ts';
import type { Areas } from '../../browser/ports/areas.ts';
import { known, withTab, type Command } from '../../browser/use-cases/command.ts';
import { makePace } from '../../browser/use-cases/pace.ts';
import { MOST } from '../../browser/domain/pace.ts';
import { folderLabel } from '../../shared/domain/names.ts';
import { fault } from '../../shared/domain/fault.ts';
import { done, failed, isRefusal, refuse, type Outcome, type Refusal } from '../../shared/domain/refusal.ts';
import { safe, safeJson } from '../../shared/domain/secrets.ts';
import type { Results } from '../../shared/ports/results.ts';
import type { Library } from '../ports/library.ts';
import type { Memory } from '../ports/memory.ts';
import { alone } from './alone.ts';
import { argsBy, drive, gotBy, keptOf, nothingKept } from './tools.ts';

export type Run = { args: Record<string, unknown>; out?: string; wait?: number; most?: number };

export async function run(command: Command & { results: Results; library: Library; areas: Areas; folder: string; memory: Memory }, given: string | null, script: string, options: Run): Promise<Outcome> {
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
  const kept = nothingKept();
  let returned: unknown;
  const asked = { command: 'run', profile: name, script, args: argsBy(options.args, command.quiet) };
  const pace = makePace(command.clock, command.say);
  const leave = () => folder.write('result.json', safeJson({ asked, requests: { ...kept.requests, waited: pace.waited() }, sites: [...kept.sites], got: command.barred ? [] : gotBy(kept, command.quiet), missing: kept.missing, returned: plain(returned), log: kept.log }));

  const lies = 'folder' in loaded ? loaded.folder : script;
  const ran = 'broken' in loaded ? { ...refuse('failed', safe`${loaded.broken}`), hushed: safe`the script did not load` } : await alone(command, name, lies, `run ${script}`, options.wait, async (left): Promise<Refusal | null> => {
    // Read once the turn is there, so that it holds what the run before has kept.
    let store!: Awaited<ReturnType<typeof keptOf>>;
    const done = await withTab(command, name, `run ${script}`, left, async (tab, turn, beside): Promise<Refusal | null> => {
      store = await keptOf(command.memory, name, lies);
      try {
        const driven = await drive({ command, tab, turn, beside, pace, most: options.most ?? MOST, folder, kept, keeping: store.keeping }, (tools) => loaded.run({ ...tools, memory: store.memory, args: options.args }));
        returned = driven.returned;
        return driven.refusal;
      } finally {
        pace.close();
      }
    });
    await Promise.all(kept.writes);
    // A file that could not be saved is what the run did not do, whatever else the script did after it.
    return kept.unsaved[0] ?? done ?? await store.remember();
  }).catch(async (e: unknown) => {
    const why = await thrownBy(command, e);
    kept.missing.unshift(why);
    await leave();
    command.say(safe`written: ${folder.path}`);
    throw fault(why);
  });

  await Promise.all(kept.writes);
  let result: Refusal | null = kept.unsaved[0] ?? ran;
  const missing = (returned as { missing?: unknown } | null | undefined)?.missing;
  if (Array.isArray(missing)) kept.missing.push(...missing);
  if (isRefusal(result)) {
    result = await quietly(command, result);
    kept.missing.unshift(result.why);
  }
  if (command.barred) await folder.takeBack();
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
