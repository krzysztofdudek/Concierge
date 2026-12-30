// What a person asks about the schedules.
import { done, failed, refuse, type Outcome } from '../../shared/domain/refusal.ts';
import { joined, safe } from '../../shared/domain/secrets.ts';
import type { Clock } from '../../shared/ports/clock.ts';
import type { Program } from '../../shared/ports/program.ts';
import type { Memory } from '../ports/memory.ts';
import type { Presence } from '../../shared/ports/presence.ts';
import { faultOf, moment, nextRun, resumed, settingsOf, stateOf } from '../domain/schedule.ts';
import { readState } from './state.ts';

export type Telling = { clock: Clock; program: Program; presence: Presence; schedules: Memory };

async function all({ program, schedules }: Pick<Telling, 'program' | 'schedules'>) {
  const read = await program.settings();
  const settings = 'config' in read ? settingsOf(read.config) : { schedules: [], alarm: null, problems: [read.broken] };
  return { ...settings, state: await readState(schedules) };
}

export async function listSchedules(at: Telling): Promise<Outcome> {
  const { schedules, alarm, problems, state } = await all(at);
  const off = new Set<string>();
  await Promise.all(schedules.map(async ({ needs }) => {
    if (needs && (await at.presence.ask({ ssh: needs.name, there: needs.there })).is !== 'there') off.add(needs.name);
  }));
  const now = at.clock.now();
  const out = schedules.map((schedule) => {
    const last = state.runs[schedule.name];
    const fault = faultOf(state, schedule);
    const ran = last?.last == null ? safe`never` : safe`${moment(last.last)}${last.code === null ? safe`` : safe`, ended ${last.code}`}`;
    const next = nextRun(schedule, last?.last ?? null, now);
    const lines = [
      safe`${schedule.name} (${schedule.profile}): ${schedule.script}, every ${schedule.everyText}${schedule.betweenText ? safe`, ${schedule.betweenText}` : safe``}`,
      safe`    last: ${ran}`,
      fault?.rests
        ? safe`    rests since ${moment(fault.since)} (${fault.code === 3 ? 'signed out' : 'the page refused'}): "concierge schedules resume ${schedule.profile}", or a sign-in, lets it go on`
        : schedule.needs && off.has(schedule.needs.name)
          ? safe`    waits: ${schedule.needs.name} is off`
          : safe`    next: ${Number.isFinite(next) ? moment(Math.max(next, now)) : 'never'}`,
      ...(fault && !fault.rests ? [safe`    a fault is open since ${moment(fault.since)} (ended ${fault.code}); what the run said: ${fault.folder}`] : []),
    ];
    return joined(lines);
  });
  const notes = [
    ...problems.map((one) => safe`${one}`),
    ...(schedules.length && !alarm ? [safe`no "alarm" in config.json: a fault is only shown here and by "concierge status"`] : []),
  ];
  return done(out.length ? out : [safe`no schedule: config.json names them under "schedules"`], notes);
}

export async function resumeSchedules(at: Telling, profile: string): Promise<boolean> {
  let changed = false;
  if ((await at.schedules.read()) === null) return false;
  await at.schedules.change((text) => {
    const state = stateOf(text);
    // A broken one is left for `serve`, which puts it aside and says so.
    if (!state) return text!;
    const after = resumed(state, profile);
    changed = after.faults.length !== state.faults.length;
    return JSON.stringify(after);
  });
  return changed;
}

export async function resume(at: Telling, profile: string): Promise<Outcome> {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(profile)) return failed(refuse('wrong', safe`a profile name is small letters, digits and dashes, not "${profile}"`));
  return done([(await resumeSchedules(at, profile)) ? safe`the schedules of "${profile}" go on` : safe`no schedule of "${profile}" rests`]);
}

/** The schedules with an open fault; only those that `config.json` still names. */
export async function openFaults(at: Telling): Promise<string[]> {
  const { schedules, state } = await all(at);
  return schedules.filter((schedule) => faultOf(state, schedule)).map((schedule) => schedule.name);
}
