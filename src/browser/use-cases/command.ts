import { refuse, told, isRefusal, type Refusal } from '../../shared/domain/refusal.ts';
import { safe, type Safe } from '../../shared/domain/secrets.ts';
import type { Clock } from '../../shared/ports/clock.ts';
import { windowNote } from '../domain/answer.ts';
import { isProfileName } from '../domain/profile.ts';
import type { Browser, Session, Tab } from '../ports/browser.ts';
import type { Profiles } from '../ports/profiles.ts';
import type { Queue } from '../ports/queue.ts';
import type { Fence } from './fence.ts';
import { takeTurn, type Turn } from './turn.ts';

export const DEFAULT_WAIT_MIN = 60;

/** What one command holds: its tabs and its places in the queues, so that stopping it gives both back. */
export type Command = {
  clock: Clock; profiles: Profiles; queue: Queue; browser: Browser; say(line: Safe): void;
  tabs: Set<Tab>; turns: Set<Turn>;
  /** Set once the profile of the command is known to be a quiet one. */
  quiet?: boolean;
  /** The profile of a quiet command, whose failures are kept. */
  profile?: string;
  /** The sentence of what was thrown, once its reason is kept. */
  thrown?: Safe;
  /** Set once the command is told to stop from outside. */
  stopping?: boolean;
  /** Set when another computer asked for the command. */
  fence?: Fence;
  /** Set once the fence refused the command at its end: what it had written does not go to whoever asked. */
  barred?: boolean;
  /** The only scripts that computer may run and see, where its `may` says so. */
  mayRun?: readonly string[];
};

export const badName = (name: string): Refusal | null => isProfileName(name)
  ? null
  : refuse('wrong', safe`a profile name is small letters, digits and dashes, not "${name}"`);

export const noProfile = (name: string): Refusal => refuse('wrong', safe`there is no profile "${name}": make it with "concierge profiles add ${name}"`);

/** Finishes what a `forget` of this name left. Its line and its queue are a new profile's once there is one. */
export async function finishForgotten({ profiles, queue }: Command, name: string): Promise<Refusal | null> {
  if (!(await profiles.has(name))) {
    await profiles.dropSettings(name);
    await queue.drop(name);
  }
  const why = await profiles.erase(name);
  return why === null ? null : refuse('failed', safe`${why}`);
}

export async function known(command: Command, name: string): Promise<Refusal | null> {
  const bad = badName(name);
  if (bad) return bad;
  if (!(await command.profiles.has(name))) return noProfile(name);
  command.quiet ||= await command.profiles.quiet(name);
  if (command.quiet) command.profile = name;
  const warning = await command.profiles.mend(name);
  if (warning) command.say(safe`${warning}`);
  return null;
}

export async function turnOf(command: Command, name: string, what: string, waitMin = DEFAULT_WAIT_MIN): Promise<Turn | Refusal> {
  const turn = await takeTurn(command, name, what, waitMin * 60_000);
  if (isRefusal(turn)) return turn;
  command.turns.add(turn);
  // It may have been forgotten since it was asked for, and a browser would make its folder again.
  if (await command.profiles.has(name)) return turn;
  if (!(await turn.others())) await command.queue.drop(name);
  await turn.release();
  command.turns.delete(turn);
  return noProfile(name);
}

/** A browser that runs, and what is to be closed in it. Call `tidy` only once the command has tabs of its own: a browser with a window may end with its last one. */
export type Ready = { session: Session; tidy(): Promise<void> };

/** The browser of a profile, started when none runs. Call it only in the profile's turn. */
export async function ensureBrowser(command: Command, name: string, window: boolean, turn: Turn): Promise<Ready | Refusal> {
  const { browser, say } = command;
  for (;;) {
    const session = await browser.running(name);
    if (!session) break;
    if ('silent' in session) return told('failed', safe`the browser of "${name}" (process ${session.silent}) does not answer; "concierge close ${name}" ends it`);
    const needsWindow = window && !session.window;
    const windowWasClosed = session.window && !window && !session.tabCount();
    if (!needsWindow && !windowWasClosed) return { session, tidy: () => closeAbandoned(command, session) };
    const scripts = await turn.tabsWait();
    await session.leave();
    if (scripts) { await turn.letTabsFinish(); continue; }
    await browser.end(name);
    break;
  }
  const language = (await command.profiles.language()) ?? undefined;
  const notes: string[] = [];
  const started = await browser.start(name, window, (line) => { notes.push(line); say(safe`${line}`); }, language);
  const session = started ? await browser.running(name) : null;
  if (!session || 'silent' in session) {
    const what = safe`Chromium did not start for "${name}"${window ? ' (is there a screen?)' : ''}`;
    return { ...refuse('failed', command.quiet && notes.length ? safe`${what}: ${notes.join('; ')}` : what), hushed: what };
  }
  return { session, tidy: async () => { await session.closeRestored(); await closeAbandoned(command, session); } };
}

const closeAbandoned = (command: Command, session: Session) => session.closeAbandoned((owner) => command.queue.lives(owner));

/** A second tab of the command, for as long as `work` takes. */
export type Beside = <T>(work: (tab: Tab) => Promise<T>) => Promise<T>;

/** Runs `work` in a tab of its own, in the profile's turn; closes the tabs it opened and nothing else. */
export async function withTab<T>(command: Command, name: string, what: string, waitMin: number | undefined, work: (tab: Tab, turn: Turn, beside: Beside) => Promise<T>): Promise<T | Refusal> {
  const turn = await turnOf(command, name, what, waitMin);
  if (isRefusal(turn)) return turn;
  let session: Session | null = null;
  let tab: Tab | null = null;
  try {
    const found = await ensureBrowser(command, name, await command.profiles.keepsWindow(name), turn);
    if (isRefusal(found)) return found;
    session = found.session;
    tab = await session.tab(await command.queue.self());
    command.tabs.add(tab);
    turn.tabs = true;
    await found.tidy();
    await command.fence?.around(tab);
    const open = session;
    const beside: Beside = async (use) => {
      const more = await open.tab(await command.queue.self());
      command.tabs.add(more);
      try {
        await command.fence?.around(more);
        return await use(more);
      } finally {
        await more.close();
        command.tabs.delete(more);
      }
    };
    const done = await work(tab, turn, beside);
    // Whatever the work made of it, a page that was kept back is why it did not come to what was asked.
    const fenced = command.fence?.refusal() ?? command.fence?.stands(tab.address());
    if (fenced) command.barred = true;
    const result = (fenced as T | null | undefined) ?? done;
    return isRefusal(result) ? (windowNote(result, session.window, name) as T) : result;
  } finally {
    if (tab) { await tab.close(); command.tabs.delete(tab); }
    await session?.leave();
    await turn.release();
    command.turns.delete(turn);
  }
}
