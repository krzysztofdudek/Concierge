// The made-up computer that every simulated port of a world works on. A command is a process on it: once it is killed,
// none of its ports does anything more.
import { fault } from '../../src/shared/domain/fault.ts';
import type { BrowserState, Ticket } from '../../src/browser/domain/profile.ts';
import type { Pace } from '../pace.ts';
import type { Site } from './browser/site.ts';

export type SimTab = { owner: number; address: string; signIn: boolean; of?: number };
export type SimBrowser = { pid: number; profile: string; window: boolean; alive: boolean; tabs: SimTab[]; silent?: boolean; language?: string };
export type SimProfile = { cookies: Map<string, string>; state: BrowserState | null; unsigned?: boolean; link?: string };
type Half = (tools: Record<string, unknown>) => unknown;
export type Script = { about: string | null; outside?: boolean; run(tools: Record<string, unknown>): unknown; writer?: { plan: Half; change: Half } };
export type Reached = { method: string; address: string; command: number; navigation?: boolean; direct?: boolean; body?: string; headers?: Record<string, string> };
/** A question of a command itself, from `call` or for a file, with what the site said about the next one. */
export type Question = { command: number; site: string; at: number; answered?: number; notBefore?: number };
export type Place = Ticket & { id: number };

export type Child = { pid: number; done: Promise<number>; stop(): void; kill(): void };

export type Computer = ReturnType<typeof makeComputer>;

export function makeComputer(made: { pace: Pace; site: Site; origin: string; elsewhere: string; sibling: string; now: number }) {
  let version = 0;
  let waiting = Promise.withResolvers<void>();
  const dead = new Set<number>();
  const never = () => new Promise<never>(() => {});
  const computer = {
    ...made,
    pid: 1000,
    config: null as unknown,
    /** The home of the person, the folder commands run in, the cards of the areas by their path, and the `origin` of each repository by its folder. */
    home: '/made-up/home',
    folder: '/made-up/home',
    cards: new Map<string, string>(),
    origins: new Map<string, string>(),
    profiles: new Map<string, SimProfile>(),
    browsers: [] as SimBrowser[],
    queues: new Map<string, Place[]>(),
    held: new Map<string, number>(),
    results: new Map<string, Map<string, string | Uint8Array>>(),
    scripts: new Map<string, Script>(),
    /** What the scripts of a profile kept, by script and part. */
    memory: new Map<string, Map<string, string>>(),
    /** Files of the person, by their path. */
    files: new Map<string, string>(),
    /** What the schedules keep, the alarms that were started, and how the alarm command ends. */
    /** The whole reasons of failures, by profile. */
    why: new Map<string, string[]>(),
    schedules: null as string | null,
    told: [] as string[][],
    foldersMade: 0,
    alarmEnds: 0,
    /** The folders that are a profile's alone, by their path. */
    scriptFolders: new Map<string, Map<string, Script>>(),
    reached: [] as Reached[],
    /** The paths of another site that lets no page ask it. */
    closedToPages: new Set<string>(),
    /** Its lid is shut: nothing on it goes on, and nothing gets to it. */
    asleep: false,
    /** What hands out messages that came while it could not take them. */
    deliveries: new Set<() => void>(),
    /** Why `config.json` cannot be read. */
    broken: null as string | null,
    /** What it calls itself. */
    called: 'made-up',
    /** The version of the wire it says, when it is not the one of this code. */
    speaks: null as number | null,
    /** Opens the lid: what came meanwhile is taken. */
    wake() {
      computer.asleep = false;
      for (const one of computer.deliveries) one();
      computer.touch();
    },
    /** The `serve` that runs here, and how many folders it made. */
    serving: null as number | null,
    scratched: 0,
    /** What `serve` wrote down, and by which process; and when the computer with the browser was last heard here. */
    note: null as null | { pid: number; connected: string[]; off: string[]; needsThere: string[] },
    heard: null as null | { name: string; at: number },
    /** Starts the shipped program here, as `serve` does. */
    spawn: null as null | ((args: string[], heard: (to: 'out' | 'err', line: string) => void) => Child),
    /** What `serve` started and has not ended. */
    children: new Set<Child>(),
    /** A command started by `serve` does not heed being told to stop. */
    deaf: false,
    /** Killing it does not take it off the list of processes, as with one that nobody reaps. */
    unreaped: false,
    /** What names lead to, and the addresses of this computer itself. */
    names: new Map<string, string[]>(),
    own: ['127.0.0.1', '::1', '198.51.100.7'],
    /** Where a command opened a tab, wrote a folder of results and loaded a script. */
    opened: [] as { pid: number; profile: string }[],
    folders: [] as { pid: number; path: string }[],
    loaded: [] as { pid: number; script: string; outside: boolean }[],
    questions: [] as Question[],
    /** How often each page that says to wait was asked. */
    visits: new Map<string, number>(),
    renamed: new Map<number, string>(),
    put: [] as { name: string; bytes: number }[],
    /** The commands that only wait for time to pass, and until when. */
    sleepers: new Map<number, number>(),
    fellAsleep: new Set<() => void>(),
    sleep(pid: number, until: number) {
      computer.sleepers.set(pid, until);
      for (const one of computer.fellAsleep) one();
    },
    /** Commands that drove a browser without holding its turn: none may. */
    wrongs: [] as string[],
    fetched: false,
    /** Why Chromium cannot start here, and what the last failed start left written down. */
    cannotStart: null as string | null,
    startFailure: null as string | null,
    /** Set aside to be erased, by the name it had. */
    aside: [] as { name: string; profile: SimProfile }[],
    /** What keeps the settings from being read or a folder from being written. */
    trouble: null as string | null,
    /** Why what was set aside cannot be erased. */
    stuck: null as string | null,
    /** What a command changed on the computer, and of which profile. */
    writes: [] as { pid: number; what: string; profile: string }[],
    /** Operations that fail once, as a defect would make them. */
    faults: new Set<string>(),
    /** Operations that fail every time, as on a full disk. */
    full: new Set<string>(),
    /** The notes of the schedules that were put aside. */
    aside_notes: [] as string[],
    /** As on a Mac: a browser with a window stays when its last tab is closed. */
    keepsWindowless: false,
    /** Who took a turn and has not given it back, followed apart from who the queue says holds it. */
    holding: new Set<{ profile: string; id: number; pid: number }>(),
    /** A browser with a window ends with its last tab. */
    closeTabs(browser: SimBrowser, gone: (tab: SimTab) => boolean) {
      browser.tabs = browser.tabs.filter((tab) => !gone(tab));
      if (browser.window && !browser.tabs.length && !computer.keepsWindowless) browser.alive = false;
      computer.touch();
    },
    dead,
    nextPid: () => ++computer.pid,
    kill(pid: number) { dead.add(pid); computer.touch(); },
    /** Something changed: whoever waits looks again. */
    touch() {
      version++;
      waiting.resolve();
      waiting = Promise.withResolvers();
    },
    version: () => version,
    changed: () => waiting.promise,
    /** Before and after anything a command does outside. A killed command stays where it is for good. */
    async gate(pid: number, operation?: string) {
      if (dead.has(pid)) await never();
      while (computer.asleep) await waiting.promise;
      if (operation) await made.pace.take(operation);
      if (dead.has(pid)) await never();
      if (operation && (computer.full.has(operation) || computer.faults.delete(operation))) throw fault(`${operation} broke`);
    },
    holds(pid: number, profile: string) {
      return computer.queues.get(profile)?.some((one) => one.id === computer.held.get(profile) && one.pid === pid) ?? false;
    },
  };
  return computer;
}
