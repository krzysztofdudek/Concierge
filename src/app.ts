import { areaProfile, profileOfFolder } from './browser/use-cases/area.ts';
import { close, closeAll, turns } from './browser/use-cases/close.ts';
import type { Command } from './browser/use-cases/command.ts';
import { makeFence } from './browser/use-cases/fence.ts';
import { forget, type Forget } from './browser/use-cases/forget.ts';
import { addProfile, listProfiles } from './browser/use-cases/profiles.ts';
import { signIn } from './browser/use-cases/sign-in.ts';
import { status } from './browser/use-cases/status.ts';
import { keepReason, quietly, thrownBy } from './browser/use-cases/why.ts';
import type { Areas } from './browser/ports/areas.ts';
import type { Browser } from './browser/ports/browser.ts';
import type { Profiles } from './browser/ports/profiles.ts';
import type { Queue } from './browser/ports/queue.ts';
import { computersOf, isElsewhere } from './far/domain/computers.ts';
import type { Program } from './shared/ports/program.ts';
import type { Line, Wire } from './far/ports/wire.ts';
import { listen } from './far/use-cases/listen.ts';
import { reachable, send, type Sent } from './far/use-cases/send.ts';
import { serve } from './far/use-cases/serve.ts';
import { served } from './far/use-cases/status.ts';
import { ask, type Asking } from './pages/use-cases/ask.ts';
import { check } from './pages/use-cases/check.ts';
import { look, type Look } from './pages/use-cases/look.ts';
import { requests, type Requests } from './pages/use-cases/requests.ts';
import type { Library } from './scripts/ports/library.ts';
import type { Memory } from './scripts/ports/memory.ts';
import { listScripts } from './scripts/use-cases/list.ts';
import { run, type Run } from './scripts/use-cases/run.ts';
import { keepSchedules } from './schedules/use-cases/keep.ts';
import { listSchedules, openFaults, resume, resumeSchedules } from './schedules/use-cases/tell.ts';
import type { Memory as ScheduleMemory } from './schedules/ports/memory.ts';
import { confirm, write, type Writing } from './scripts/use-cases/write.ts';
import type { Plans } from './scripts/ports/plans.ts';
import { fault } from './shared/domain/fault.ts';
import { failed, hush, isRefusal, type Outcome, type Refusal } from './shared/domain/refusal.ts';
import { safe, joined, type Safe } from './shared/domain/secrets.ts';
import { VERSION } from './shared/domain/version.ts';
import type { Clock } from './shared/ports/clock.ts';
import type { Results } from './shared/ports/results.ts';
import type { Presence } from './shared/ports/presence.ts';

export type Ports = { clock: Clock; results: Results; profiles: Profiles; queue: Queue; browser: Browser; library: Library; areas: Areas; folder: string; wire: Wire; program: Program; presence: Presence; memory: Memory; plans: Plans; schedules: ScheduleMemory };

/** The application of one command: its ports are made for it, so the queue and the browser know whose tabs and place are whose. */
export function makeApp(ports: Ports, say: (line: Safe) => void, limits: { sites: string[] | null; scripts: string[] | null } | null = null, print: (line: Safe) => void = () => {}) {
  const command: Command & { results: Results; library: Library; areas: Areas; folder: string; memory: Memory; plans: Plans } = { ...ports, say, tabs: new Set(), turns: new Set(), ...(limits ? { fence: makeFence(ports.browser, limits.sites), ...(limits.scripts ? { mayRun: limits.scripts } : {}) } : {}) };
  /** What a quiet profile's command ends with names nothing that it keeps to itself. */
  const quieted = async (work: () => Promise<Outcome>): Promise<Outcome> => {
    try {
      const outcome = await work();
      return outcome.refusal ? { ...outcome, refusal: await quietly(command, outcome.refusal) } : outcome;
    } catch (e) {
      if (!command.quiet) throw e;
      throw fault(await thrownBy(command, e));
    }
  };
  /** Without a name it is the profile of the area of the folder. */
  const named = async (name: string | null, then: (name: string) => Promise<Outcome>): Promise<Outcome> => {
    const found = name ?? await profileOfFolder(command);
    return isRefusal(found) ? failed(found) : quieted(() => then(found));
  };
  const far = { ...ports, say, print, lines: new Set<Line>(), stopping: false, keepWhy: (name: string, reason: Safe, said: Safe) => keepReason({ ...command, profile: name }, reason, said) };
  let serving: Promise<Outcome> | null = null;
  const told = { clock: ports.clock, program: ports.program, presence: ports.presence, schedules: ports.schedules };
  /** `serve` also starts the scripts of the schedules, until it is stopped. */
  const kept = () => keepSchedules({ ...told, results: ports.results, say, get stopping() { return far.stopping; } });
  /** A fault of a schedule that is open counts as broken. */
  async function works(): Promise<Outcome> {
    const found = await status(command);
    const open = found.ends === 'failed' ? [] : await openFaults(told);
    if (!open.length) return found;
    const what = open.length === 1 ? safe`the schedule "${open[0]}" has an open fault` : safe`the schedules ${joined(open.map((one) => safe`"${one}"`), ', ')} have open faults`;
    return { out: [safe`concierge ${VERSION} is broken: ${what}. "concierge schedules" says what happened`], err: [], ends: 'failed' };
  }
  return {
    /** Whether the browser of this computer is on another one. */
    async away() {
      const read = await ports.program.settings();
      return 'config' in read && isElsewhere(read.config);
    },
    /** Whether `config.json` limits a computer by `may`. */
    async limitsUnsaid() {
      const read = await ports.program.settings();
      return 'config' in read && computersOf(read.config).computers.some((one) => one.may !== null);
    },
    areaProfile: () => areaProfile(command),
    send: (sent: Sent) => send(far, sent),
    reachable: () => reachable(far, VERSION),
    serve: () => (serving = serve(far, kept)),
    listen: () => (serving = listen(far)),
    profiles: () => listProfiles(command),
    addProfile: (name: string) => addProfile(command, name),
    signIn: (given: string | null, addresses: string[], waitMin?: number) => named(given, async (name) => {
      const outcome = await signIn(command, name, addresses, waitMin);
      if (!outcome.refusal) {
        await ports.memory.forgetHeaders(name);
        await resumeSchedules(told, name);
      }
      return outcome;
    }),
    check: (given: string | null, addresses: string[], waitMin?: number) => named(given, (name) => check(command, name, addresses, waitMin)),
    look: (given: string | null, address: string, options: Look) => named(given, (name) => look(command, name, address, options)),
    ask: (given: string | null, page: string, address: string, options: Asking) => named(given, (name) => ask(command, name, page, address, options)),
    requests: (given: string | null, address: string, options: Requests) => named(given, (name) => requests(command, name, address, options)),
    run: (name: string | null, script: string, options: Run) => quieted(() => run(command, name, script, options)),
    write: (name: string | null, script: string, options: Writing) => quieted(() => write(command, name, script, options)),
    confirm: (folder: string, waitMin?: number) => quieted(() => confirm(command, folder, waitMin)),
    /** A refusal that comes before the command begins, as to another computer. */
    refusedOf: async (name: string | null, refusal: Refusal): Promise<Refusal> => (name !== null && await ports.profiles.quiet(name) ? hush(refusal) : refusal),
    schedules: () => listSchedules(told),
    resume: (name: string) => resume(told, name),
    status: async () => served(ports.program, await works(), VERSION),
    forget: (name: string, options: Forget) => forget(command, name, options, async (gone) => {
      await ports.memory.drop(gone);
      await resumeSchedules(told, gone);
    }),
    scripts: (given: string | null) => listScripts(command, given),
    turns: (given: string | null) => named(given, (name) => turns(command, name)),
    close: (given: string | null, waitMin?: number) => named(given, (name) => close(command, name, waitMin)),
    closeAll: (waitMin?: number) => closeAll(command, waitMin),
    /** Closes the tabs of its command and leaves the queue. */
    async stop() {
      command.stopping = far.stopping = true;
      for (const line of far.lines) line.close();
      await serving;
      await Promise.all([...command.tabs].map((tab) => tab.close()));
      await Promise.all([...command.turns].map((turn) => turn.release()));
    },
  };
}

export type App = ReturnType<typeof makeApp>;
