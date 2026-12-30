/** When a schedule runs, what is a fault and when an alarm goes out: plain data and a moment given to it. */
import { thereOf } from '../../shared/domain/presence.ts';

export type Window = { days: number[]; from: number; to: number };
export type Schedule = { name: string; profile: string; script: string; args: Record<string, string | number | boolean>; every: number; everyText: string; between: Window | null; betweenText: string; needs: { name: string; there: string[] } | null };
export type Settings = { schedules: Schedule[]; alarm: string[] | null; problems: string[] };

export const BUSY_WAIT_MIN = 2;
export const LONGEST_RUN_MS = 60 * 60_000;
/** So many runs in a row that found the browser busy are a fault. */
export const BUSY_MOST = 12;

const UNITS: Record<string, number> = { m: 60_000, h: 3_600_000, d: 86_400_000 };
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const RESERVED = ['out', 'wait', 'most', 'asked-from-far'];
const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const word = (value: unknown): value is string => typeof value === 'string' && value !== '' && !value.startsWith('-') && !value.includes('\0');

function daysOf(text: string): number[] | null {
  const days = new Set<number>();
  for (const part of text.toLowerCase().split(',')) {
    const [first = '', last = first] = part.split('-');
    const [from, to] = [DAYS.indexOf(first), DAYS.indexOf(last)];
    if (from < 0 || to < 0) return null;
    for (let day = from; ; day = (day + 1) % 7) {
      days.add(day);
      if (day === to) break;
    }
  }
  return [...days];
}

/** `Mon-Fri 06:00-18:00`, or the hours alone for every day. */
export function windowOf(text: string): Window | null {
  const [, days, h1, m1, h2, m2] = /^(?:([A-Za-z,-]+) +)?(\d\d):(\d\d)-(\d\d):(\d\d)$/.exec(text.trim()) ?? [];
  const [from, to] = [Number(h1) * 60 + Number(m1), Number(h2) * 60 + Number(m2)];
  const on = days === undefined ? [0, 1, 2, 3, 4, 5, 6] : daysOf(days);
  return on && from < to && to <= 24 * 60 && Number(m1) < 60 && Number(m2) < 60 ? { days: on, from, to } : null;
}

export function settingsOf(config: unknown): Settings {
  const found: Settings = { schedules: [], alarm: null, problems: [] };
  if (!object(config)) return found;
  const { alarm, schedules } = config;
  if (alarm !== undefined) {
    if (Array.isArray(alarm) && alarm.length && alarm.every((one) => typeof one === 'string' && one !== '')) found.alarm = alarm as string[];
    else found.problems.push('"alarm" in config.json is a command and its words, in a list');
  }
  if (schedules === undefined) return found;
  if (!object(schedules)) return { ...found, problems: [...found.problems, '"schedules" in config.json is not a list by name'] };
  for (const [name, one] of Object.entries(schedules)) {
    const { profile, script, args = {}, every, between, needs } = object(one) ? one : {};
    const there = typeof needs === 'string' ? thereOf(config, needs) : null;
    const wrong = (what: string) => found.problems.push(`the schedule "${name}" ${what}`);
    const [, count, unit = ''] = /^(\d+)([mhd])$/.exec(typeof every === 'string' ? every : '') ?? [];
    const window = between === undefined ? null : windowOf(typeof between === 'string' ? between : '');
    if (!word(profile) || !/^[a-z0-9][a-z0-9-]*$/.test(profile)) wrong('needs "profile": the name of a profile');
    else if (!word(script)) wrong('needs "script": the name of a learned script');
    else if (!Number(count)) wrong('needs "every": a number with m, h or d, such as "5m"');
    else if (between !== undefined && !window) wrong('has a "between" that is not like "Mon-Fri 06:00-18:00"');
    else if (!object(args) || !Object.entries(args).every(([key, value]) => /^\w[\w.-]*$/.test(key) && !RESERVED.includes(key) && ['string', 'number', 'boolean'].includes(typeof value))) wrong(`has "args" that are not plain names with plain values, or use one of ${RESERVED.join(', ')}`);
    else if (needs !== undefined && !there) wrong('has a "needs" that is not the name of a computer under "computers" with a "there"');
    else found.schedules.push({ needs: there ? { name: needs as string, there } : null, name, profile, script, args: args as Schedule['args'], every: Number(count) * UNITS[unit]!, everyText: every as string, between: window, betweenText: (between as string | undefined) ?? '' });
  }
  return found;
}

/** The first moment from `at` on that the window holds, in the time of the computer. */
export function inWindow(window: Window | null, at: number): number {
  if (!window) return at;
  const day = new Date(at);
  for (let ahead = 0; ahead <= 7; ahead++) {
    const moment = (minutes: number) => new Date(day.getFullYear(), day.getMonth(), day.getDate() + ahead, 0, minutes);
    if (!window.days.includes(moment(0).getDay())) continue;
    const first = Math.max(at, moment(window.from).getTime());
    if (first < moment(window.to).getTime()) return first;
  }
  return Number.POSITIVE_INFINITY;
}

/** What was missed, as while the computer slept, is run once. A last run that lies in the future, as after a clock that was set back, counts for nothing. */
export const nextRun = (schedule: Schedule, last: number | null, now: number): number => inWindow(schedule.between, last === null || last > now ? now : Math.max(now, last + schedule.every));

export type Record_ = { last: number | null; code: number | null; busy: number; sites: string[] };
/** `rests`: after signed out or refused, no schedule of the profile that asked one of the sites runs. */
export type Fault = { id: string; profile: string; rests: boolean; sites: string[]; since: number; code: number; alarmed: boolean; folder: string };
export type State = { runs: Record<string, Record_>; faults: Fault[] };

export const noState = (): State => ({ runs: {}, faults: [] });

const runFits = (one: unknown) => object(one) && (one.last === null || typeof one.last === 'number') && Array.isArray(one.sites);
const faultFits = (one: unknown) => object(one) && typeof one.id === 'string' && Array.isArray(one.sites);

/** Null for a note that is broken. */
export function stateOf(text: string | null): State | null {
  if (text === null) return noState();
  let state: unknown;
  try { state = JSON.parse(text); } catch {
    return null; // half of a note, or somebody else's file
  }
  return object(state) && object(state.runs) && Object.values(state.runs).every(runFits) && Array.isArray(state.faults) && state.faults.every(faultFits) ? state as State : null;
}

const recordOf = (state: State, name: string): Record_ => state.runs[name] ?? { last: null, code: null, busy: 0, sites: [] };

/** Where the failing run named no site, the whole profile rests rather than ask it again. */
const meets = (fault: Fault, schedule: { name: string; profile: string }, sites: readonly string[]) => fault.id === schedule.name
  || (fault.rests && fault.profile === schedule.profile && (!fault.sites.length || sites.some((site) => fault.sites.includes(site))));

/** The open fault a schedule stands under: its own, or one of a site that rests. */
export function faultOf(state: State, schedule: { name: string; profile: string }): Fault | null {
  const sites = recordOf(state, schedule.name).sites;
  return state.faults.find((fault) => fault.rests && meets(fault, schedule, sites)) ?? state.faults.find((fault) => fault.id === schedule.name) ?? null;
}

export const begun = (state: State, name: string, now: number): State =>
  ({ ...state, runs: { ...state.runs, [name]: { ...recordOf(state, name), last: now } } });

export type Ended = { code: number; sites: readonly string[]; folder: string; now: number };

/** What a run's end means. `failed` says that this run is a fault, new or lasting. */
export function ended(state: State, schedule: Schedule, { code, sites, folder, now }: Ended): { state: State; failed: boolean } {
  const before = recordOf(state, schedule.name);
  const busy = code === 75 ? before.busy + 1 : 0;
  const all = [...new Set([...before.sites, ...sites])];
  const runs = { ...state.runs, [schedule.name]: { ...before, code, busy, sites: all } };
  if (code === 0) return { state: { runs, faults: state.faults.filter((fault) => fault.rests || fault.id !== schedule.name) }, failed: false };
  if (code === 75 && busy < BUSY_MOST) return { state: { ...state, runs }, failed: false };
  const rests = code === 3 || code === 4;
  const open = state.faults.find((fault) => meets(fault, schedule, all) && (fault.rests || fault.id === schedule.name));
  if (!open) return { state: { runs, faults: [...state.faults, { id: schedule.name, profile: schedule.profile, rests, sites: rests ? [...sites] : [], since: now, code, alarmed: false, folder }] }, failed: true };
  const worse = rests && !open.rests;
  return { state: { runs, faults: state.faults.map((fault) => (fault === open ? { ...fault, ...(worse ? { rests, sites: [...sites], code } : {}), folder } : fault)) }, failed: true };
}

export const alarmed = (state: State, fault: Pick<Fault, 'id' | 'since'>): State =>
  ({ ...state, faults: state.faults.map((one) => (one.id === fault.id && one.since === fault.since ? { ...one, alarmed: true } : one)) });

/** The person's word, or a sign-in: what rested goes on, and the fault is closed. */
export const resumed = (state: State, profile: string): State =>
  ({ ...state, faults: state.faults.filter((fault) => !(fault.rests && fault.profile === profile)) });

export function moment(at: number): string {
  const day = new Date(at);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())} ${two(day.getHours())}:${two(day.getMinutes())}`;
}
