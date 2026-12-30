// The part of `serve` that starts the learned scripts at their times.
import { safe, safeText, asItIs, joined, type Safe } from '../../shared/domain/secrets.ts';
import { folderLabel } from '../../shared/domain/names.ts';
import type { Clock } from '../../shared/ports/clock.ts';
import type { Program, Running } from '../../shared/ports/program.ts';
import type { ResultFolder, Results } from '../../shared/ports/results.ts';
import type { Memory } from '../ports/memory.ts';
import type { Presence } from '../../shared/ports/presence.ts';
import { firstLine } from '../../shared/domain/refusal.ts';
import { alarmed, begun, BUSY_WAIT_MIN, ended, faultOf, LONGEST_RUN_MS, nextRun, noState, settingsOf, stateOf, type Fault, type Schedule, type State } from '../domain/schedule.ts';
import { readAndMend } from './state.ts';

export type Keeping = { clock: Clock; results: Results; program: Program; presence: Presence; schedules: Memory; say(line: Safe): void; stopping?: boolean };

/** How often `config.json` is read again. */
const TICK = 60_000;
/** How long a run has to end after it was told to. */
const GRACE = 5000;
/** How often a computer that a schedule waits for is asked. */
const ASK_AGAIN = 30_000;

type Job = { running: Running | null; over: Promise<void> };

/** Runs until the command is stopped. */
export async function keepSchedules(at: Keeping): Promise<void> {
  const { clock, program, say, schedules: memory } = at;
  const jobs = new Map<string, Job>();
  const alarming = new Set<string>();
  let said = '';
  let finished = 0;
  /** The schedules whose computer was not there, with the moment to ask again. */
  const waits = new Map<string, number>();

  /** Whether the computer that the schedule needs is there; a run that is left out is no fault and ends none. */
  async function found({ name, needs }: Schedule): Promise<boolean> {
    if (!needs) return true;
    const answer = await at.presence.ask({ ssh: needs.name, there: needs.there });
    if (answer.is === 'there') {
      if (waits.delete(name)) say(safe`the schedule "${name}" goes on: ${needs.name} is there`);
      return true;
    }
    if (!waits.has(name)) say(safe`the schedule "${name}" waits: ${needs.name} is off${answer.failed ? safe`, its "there" cannot be run: ${safeText(answer.failed)}` : safe``}`);
    waits.set(name, clock.now() + ASK_AGAIN);
    return false;
  }

  /** What could not be written down yet. It counts meanwhile, so that a note that cannot be written sends no alarm twice. */
  let held: ((state: State) => State)[] = [];
  const apply = (state: State, some = held) => some.reduce((so, one) => one(so), state);

  async function read(): Promise<State> {
    try { return apply(await readAndMend(memory, say)); } catch (e) {
      // Any reason: `serve` goes on with what it holds, and the log says why.
      say(safe`the note of the schedules cannot be read: ${firstLine(e)}`);
      return apply(noState());
    }
  }

  /** Says why it could not be written; `unwritten` is what counts then. */
  async function note(to: (state: State) => State, unwritten: (why: string) => (state: State) => State = () => to): Promise<string | null> {
    let taken = 0;
    try {
      await readAndMend(memory, say);
      await memory.change((text) => {
        taken = held.length;
        return JSON.stringify(to(apply(stateOf(text) ?? noState(), held.slice(0, taken))));
      });
      held = held.slice(taken);
      return null;
    } catch (e) {
      // Any reason, such as a full disk: it is a fault of the schedule that was being noted.
      const why = firstLine(e);
      say(safe`the note of the schedules cannot be written: ${why}`);
      held.push(unwritten(why));
      return why;
    }
  }

  async function settings() {
    const read = await program.settings();
    // A file that cannot be read is told by `serve` itself; nothing is started from it.
    const found = settingsOf('config' in read ? read.config : null);
    const trouble = found.problems.join('; ');
    if (trouble && trouble !== said) say(safe`${trouble}`);
    said = trouble;
    return found;
  }

  /** Not awaited: the command of the person may take as long as it likes. */
  function alarm(command: readonly string[] | null, name: string, fault: Fault) {
    const key = `${fault.id} ${fault.since}`;
    if (!command || fault.alarmed || alarming.has(key)) return;
    alarming.add(key);
    say(safe`the alarm of the schedule "${name}" goes out`);
    void program.tell([...command, name, fault.folder]).then(async (code) => {
      if (code === 0) await note((state) => alarmed(state, fault));
      else say(safe`the alarm ended with ${code}: it is tried again with the next failure`);
    }).catch((e: unknown) => {
      say(safe`the alarm could not be started: ${firstLine(e)}`); // whatever it was, the next failure tries again
    }).finally(() => alarming.delete(key));
  }

  /** Starts the script and waits for it: null when `serve` is stopping. */
  async function launch(schedule: Schedule, job: Job, folder: ResultFolder, lines: Safe[]): Promise<number | null> {
    const args = Object.entries(schedule.args).filter(([, value]) => value !== false).map(([name, value]) => (value === true ? `--${name}` : `--${name}=${value}`));
    const started = program.start(['run', schedule.profile, schedule.script, ...args, '--out', folder.path, '--wait', String(BUSY_WAIT_MIN)], (_to, line) => lines.push(asItIs(line)));
    job.running = started;
    let code: number | null = null;
    const done = started.done.then((one) => { code = one; });
    // Only the time that the computer was awake counts: a sleep passes in one step, and counts as one.
    for (let awake = 0; code === null && !at.stopping && awake < LONGEST_RUN_MS;) {
      const from = clock.now();
      await Promise.race([done, clock.wait(() => code !== null || !!at.stopping, from + Math.min(TICK, LONGEST_RUN_MS - awake))]);
      awake += Math.min(clock.now() - from, TICK);
    }
    const late = code === null && !at.stopping;
    if (code === null) {
      started.stop();
      await Promise.race([done, clock.wait(() => code !== null, clock.now() + GRACE).then((inTime) => { if (!inTime) started.kill(); })]);
      await done;
    }
    // Stopping `serve` is no fault of the script, and the next one runs it again when its time comes.
    if (at.stopping) return null;
    if (!late) return code!;
    lines.push(safe`concierge: the run lasted longer than an hour and was ended`);
    return 1;
  }

  /** The sites it asked, or null for a `result.json` that is not whole. */
  function sitesOf(result: string): string[] | null {
    try {
      const { sites = [] } = JSON.parse(result) as { sites?: string[] };
      return Array.isArray(sites) ? sites : null;
    } catch {
      return null; // half of a file: the run that wrote it did not come through
    }
  }

  /** Whatever goes wrong here is a fault of this schedule alone. */
  async function run(schedule: Schedule, job: Job, command: readonly string[] | null, unnoted: string | null) {
    const lines: Safe[] = [];
    let folder: ResultFolder | null = null;
    let sites: string[] = [];
    let code = 1;
    const unwritten = (why: string) => safe`concierge: the note of the schedules could not be written: ${why}`;
    try {
      folder = await at.results.folder(folderLabel(`schedule ${schedule.name}`));
      const came = await launch(schedule, job, folder, lines);
      if (came === null) return;
      code = came;
      const result = await folder.read('result.json');
      const asked = result === null ? [] : sitesOf(result);
      if (asked) sites = asked;
      else {
        lines.push(safe`concierge: result.json is not whole`);
        code ||= 1;
      }
    } catch (e) {
      // Any reason: it is the fault of this schedule, and its alarm carries the sentence.
      lines.push(safe`concierge: ${firstLine(e)}`);
      code = 1;
    }
    if (unnoted !== null) {
      lines.push(unwritten(unnoted));
      code ||= 1;
    }
    // Taken once: what is held is applied again, and a fault is known by the moment it began.
    const now = clock.now();
    const end = (with_: number) => (state: State) => ended(state, schedule, { code: with_, sites, folder: folder?.path ?? '', now }).state;
    let failed = ended(await read(), schedule, { code, sites, folder: '', now }).failed;
    await note(end(code), (why) => {
      if (code === 0) lines.push(unwritten(why));
      code ||= 1;
      failed = true;
      return end(code);
    });
    say(safe`the schedule "${schedule.name}" ended ${code}`);
    try {
      if (failed) await folder?.write('said.txt', asItIs(`${joined(lines)}\n`));
      else if ((await folder!.names()).every((name) => name === 'result.json')) await folder!.remove();
    } catch (e) {
      // Any reason: the alarm goes out all the same.
      say(safe`the folder of the schedule "${schedule.name}" could not be written: ${firstLine(e)}`);
    }
    const fault = failed ? faultOf(await read(), schedule) : null;
    if (fault) alarm(command, schedule.name, fault);
  }

  while (!at.stopping) {
    const { schedules, alarm: command } = await settings();
    let until = clock.now() + TICK;
    for (const schedule of schedules) {
      if (jobs.has(schedule.name)) continue;
      const state = await read();
      const now = clock.now();
      const next = nextRun(schedule, state.runs[schedule.name]?.last ?? null, now);
      if (next > now) { until = Math.min(until, next); continue; }
      const open = faultOf(state, schedule);
      const asked = schedule.needs ? waits.get(schedule.name) ?? 0 : 0;
      if (asked > now && !open?.rests) { until = Math.min(until, asked); continue; }
      if (open?.rests) {
        await note((one) => begun(one, schedule.name, now));
        // Nothing is asked; an alarm that has not arrived is tried again when the run would have failed.
        alarm(command, open.id, open);
        continue;
      }
      const job: Job = { running: null, over: Promise.resolve() };
      jobs.set(schedule.name, job);
      job.over = (async () => {
        if (!(await found(schedule)) || at.stopping) return;
        const started = clock.now();
        await run(schedule, job, command, await note((one) => begun(one, schedule.name, started)));
      })().catch((e: unknown) => {
        say(safe`the schedule "${schedule.name}": ${firstLine(e)}`); // a fault here ends neither `serve` nor the others
      }).then(() => { jobs.delete(schedule.name); finished++; });
    }
    const seen = finished;
    await Promise.race([clock.wait(() => !!at.stopping || finished !== seen, until), ...[...jobs.values()].map((job) => job.over)]);
  }
  await Promise.all([...jobs.values()].map((job) => job.over));
}
