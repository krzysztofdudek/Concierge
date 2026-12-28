// The made-up computer that every simulated port of a world works on. A command is a process on it: once it is killed,
// none of its ports does anything more.
import { fault } from '../../src/shared/domain/fault.ts';
import type { BrowserState, Ticket } from '../../src/browser/domain/profile.ts';
import type { Pace } from '../pace.ts';
import type { Site } from './browser/site.ts';

export type SimTab = { owner: number; address: string; signIn: boolean; of?: number };
export type SimBrowser = { pid: number; profile: string; window: boolean; alive: boolean; tabs: SimTab[] };
export type SimProfile = { cookies: Map<string, string>; state: BrowserState | null };
export type Script = { about: string | null; run(tools: Record<string, unknown>): unknown };
export type Reached = { method: string; address: string; command: number };
export type Place = Ticket & { id: number };

export type Computer = ReturnType<typeof makeComputer>;

export function makeComputer(made: { pace: Pace; site: Site; origin: string; elsewhere: string; now: number }) {
  let version = 0;
  let waiting = Promise.withResolvers<void>();
  const dead = new Set<number>();
  const never = () => new Promise<never>(() => {});
  const computer = {
    ...made,
    pid: 1000,
    config: null as unknown,
    profiles: new Map<string, SimProfile>(),
    browsers: [] as SimBrowser[],
    queues: new Map<string, Place[]>(),
    held: new Map<string, number>(),
    results: new Map<string, Map<string, string | Uint8Array>>(),
    scripts: new Map<string, Script>(),
    reached: [] as Reached[],
    /** Commands that drove a browser without holding its turn: none may. */
    wrongs: [] as string[],
    fetched: false,
    /** Operations that fail once, as a defect would make them. */
    faults: new Set<string>(),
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
      if (operation) await made.pace.take(operation);
      if (dead.has(pid)) await never();
      if (operation && computer.faults.delete(operation)) throw fault(`${operation} broke`);
    },
    holds(pid: number, profile: string) {
      return computer.queues.get(profile)?.some((one) => one.id === computer.held.get(profile) && one.pid === pid) ?? false;
    },
  };
  return computer;
}
