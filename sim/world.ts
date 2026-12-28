// A made-up computer with a made-up website behind it, and the whole application on it. A test, and whoever
// explores, act through the same moves; after each, what must always hold is checked.
import type { Ports } from '../src/app.ts';
import { isProfileName, type BrowserState, type Ticket } from '../src/browser/domain/profile.ts';
import { openDoor } from '../src/doors/cli.ts';
import { drained, makePace } from './pace.ts';
import { simulatedBrowser } from './ports/browser/browser.ts';
import { simulatedProfiles } from './ports/browser/profiles.ts';
import { simulatedQueue } from './ports/browser/queue.ts';
import type { Site } from './ports/browser/site.ts';
import { makeComputer, type Script } from './ports/computer.ts';
import { simulatedLibrary } from './ports/scripts/library.ts';
import { simulatedClock } from './ports/shared/clock.ts';
import { simulatedResults } from './ports/shared/results.ts';

export type WorldDescription = { name: string; site: Site; origin: string; elsewhere: string; secrets: readonly string[] };

export type Move =
  | { command: string[] }
  | { signIn: string }
  | { closeWindow: string }
  | { hold: string }
  | { release: string }
  | { kill: number }
  | { stop: number }
  | { killBrowser: string }
  | { signOutEverybody: true }
  | { later: number };

/** What the computer held before the first move, as it was written down. */
export type Saved = { config?: unknown; profile?: { name: string; state: BrowserState | null }; ticket?: Ticket };

export type Command = {
  pid: number;
  argv: readonly string[];
  out: string;
  err: string;
  code: number | null;
  /** Ends with its code. A killed command never does. */
  done: Promise<number>;
  /** Resolves when it has printed what fits. */
  says(pattern: RegExp): Promise<void>;
};

export type World = Awaited<ReturnType<typeof openWorld>>;

const FIRST_DAY = '2031-03-10T09:00:00.000Z';

export async function openWorld({ description, firstDay = FIRST_DAY, saved, profiles = ['home'], keepsWindowless = false }: { description: WorldDescription; firstDay?: string; saved?: Saved; profiles?: readonly string[]; keepsWindowless?: boolean }) {
  const pace = makePace();
  const computer = makeComputer({ pace, site: description.site, origin: description.origin, elsewhere: description.elsewhere, now: Date.parse(firstDay) });
  computer.keepsWindowless = keepsWindowless;
  const commands: (Command & { stop(): Promise<number>; hear: Set<() => void> })[] = [];
  const journal: Move[] = [];
  /** What each learned script said that it reads. */
  const scriptReads = new Map<string, string[]>();
  const secrets = [...description.secrets];

  if (saved) {
    computer.config = saved.config ?? null;
    if (saved.profile && isProfileName(saved.profile.name)) computer.profiles.set(saved.profile.name, { cookies: new Map(), state: saved.profile.state });
    if (saved.ticket) computer.queues.set(saved.profile?.name ?? 'home', [{ ...saved.ticket, id: 1 }]);
    computer.dead.add(saved.ticket?.pid ?? 0);
  }

  const portsFor = (pid: number): Ports => ({
    clock: simulatedClock(computer, pid),
    results: simulatedResults(computer, pid),
    profiles: simulatedProfiles(computer, pid),
    queue: simulatedQueue(computer, pid),
    browser: simulatedBrowser(computer, pid),
    library: simulatedLibrary(computer, pid),
  });

  function run(argv: readonly string[]): Command {
    const pid = computer.nextPid();
    const hear = new Set<() => void>();
    const command = { pid, argv, out: '', err: '', code: null as number | null, hear } as (typeof commands)[number];
    const print = (into: 'out' | 'err') => (line: string) => {
      command[into] += `${line}\n`;
      for (const one of hear) one();
    };
    const door = openDoor(() => portsFor(pid), { out: print('out'), err: print('err') });
    let over!: (code: number) => void;
    command.done = new Promise((resolve) => { over = resolve; });
    const end = (code: number) => {
      if (computer.dead.has(pid) || command.code !== null) return;
      command.code = code;
      computer.dead.add(pid);
      computer.touch();
      over(code);
    };
    command.says = (pattern) => new Promise((resolve) => {
      const look = () => { if (pattern.test(command.out + command.err)) { hear.delete(look); resolve(); } };
      hear.add(look);
      look();
    });
    command.stop = async () => { end(await door.stop(130)); return command.done; };
    commands.push(command);
    void door.run([...argv]).then(end);
    return command;
  }

  const running = (name: string) => computer.browsers.filter((one) => one.alive && one.profile === name);
  const said = (command: Command, address: string) => command.argv.some((word, i) => command.argv[i - 1] === '--reads' && address.includes(word))
    || (command.argv[0] === 'run' && (scriptReads.get(command.argv[2] ?? '') ?? []).some((word) => address.includes(word)));

  /** What must hold after every move in every world. Each sentence says what broke. */
  function broken(): string[] {
    const found = [...computer.wrongs];
    for (const name of computer.profiles.keys()) {
      if (running(name).length > 1) found.push(`${running(name).length} browsers run for the profile ${name}`);
      const holders = [...computer.holding].filter((one) => one.profile === name && !computer.dead.has(one.pid));
      if (holders.length > 1) found.push(`${holders.length} commands hold the turn of ${name}`);
    }
    for (const browser of computer.browsers.filter((one) => one.alive)) {
      for (const tab of browser.tabs) {
        const owner = commands.find((one) => one.pid === tab.owner);
        // A killed command cleans nothing up, and a window that waits for the person stays with its tabs.
        if (owner && owner.code !== null && !tab.signIn && owner.argv[0] !== 'sign-in') found.push(`a tab of the command that ended stays open: ${owner.argv.join(' ')}`);
      }
    }
    for (const { method, address, command } of computer.reached) {
      const from = commands.find((one) => one.pid === command);
      const signsIn = new URL(address).pathname === description.site.signInPath;
      if (method !== 'GET' && method !== 'HEAD' && !signsIn && from && !said(from, address)) found.push(`${method} ${address} reached the site, and ${from.argv.join(' ')} never said that it reads`);
    }
    const printed = commands.map((one) => one.out + one.err).join('');
    const kept = [...computer.results.values()].flatMap((files) => [...files.values()]).map((data) => (typeof data === 'string' ? data : new TextDecoder().decode(data))).join('');
    for (const secret of secrets) if (printed.includes(secret) || kept.includes(secret)) found.push(`the secret ${secret} was printed or saved`);
    return found;
  }

  function check() {
    const found = broken();
    if (found.length) throw new Error(`${found[0]}, after move ${journal.length}: ${JSON.stringify(journal.at(-1))}`);
  }

  const command = (at: number) => {
    const found = commands[at];
    if (!found) throw new Error(`there is no command ${at}`);
    return found;
  };

  async function move(one: Move): Promise<void> {
    journal.push(one);
    if ('command' in one) run(one.command);
    else if ('hold' in one) pace.hold(one.hold);
    else if ('release' in one) pace.release(one.release);
    else if ('kill' in one) computer.kill(command(one.kill).pid);
    else if ('stop' in one) await command(one.stop).stop();
    else if ('later' in one) { computer.now += one.later; computer.touch(); }
    else if ('signOutEverybody' in one) for (const profile of computer.profiles.values()) profile.cookies.clear();
    else if ('killBrowser' in one) { for (const browser of running(one.killBrowser)) browser.alive = false; computer.touch(); }
    else if ('signIn' in one) {
      // The person types into the window and is sent on.
      const browser = running(one.signIn).find((found) => found.window);
      if (browser) computer.profiles.get(one.signIn)?.cookies.set(description.origin, `${description.site.cookie.name}=${description.site.cookie.value}`);
    } else {
      for (const browser of running(one.closeWindow).filter((found) => found.window)) computer.closeTabs(browser, () => true);
    }
    await drained();
    check();
  }

  const world = {
    computer,
    journal,
    commands,
    move,
    check,
    /** Starts a command and lets everything go on that can. */
    async start(...argv: string[]): Promise<Command> {
      await move({ command: argv });
      return commands.at(-1)!;
    },
    /** A command from its start to its end. */
    async run(...argv: string[]): Promise<Command> {
      const started = await world.start(...argv);
      await started.done;
      check();
      return started;
    },
    hold: (operation: string) => move({ hold: operation }),
    release: (operation: string) => move({ release: operation }),
    reached: (operation: string) => pace.reached(operation),
    /** A script that the person has learned, with what it says that it reads. */
    learn(name: string, script: Script['run'], { about = null as string | null, reads = [] as string[] } = {}) {
      computer.scripts.set(name, { about, run: script });
      scriptReads.set(name, reads);
    },
    browsers: running,
    tabs: (name = 'home') => running(name).flatMap((one) => one.tabs).length,
    /** The files of one folder of results. */
    files(folder: string): Record<string, string> {
      return Object.fromEntries([...(computer.results.get(folder) ?? [])].map(([name, data]) => [name, typeof data === 'string' ? data : new TextDecoder().decode(data)]));
    },
    /** What was written down about the profiles, to open another world on it. */
    saved: (name = 'home'): Saved => ({ config: computer.config, profile: { name, state: computer.profiles.get(name)?.state ?? null } }),
  };
  // The application makes its own starting state.
  for (const name of profiles) if (!computer.profiles.has(name)) await world.run('profiles', 'add', name);
  journal.length = 0;
  commands.length = 0;
  return world;
}

export async function play(world: World, journal: readonly Move[]): Promise<void> {
  for (const move of journal) await world.move(move);
}
