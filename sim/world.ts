// A made-up computer with a made-up website behind it, and the whole application on it. A test, and whoever
// explores, act through the same moves; after each, what must always hold is checked.
import type { Ports } from '../src/app.ts';
import type { Line } from '../src/far/ports/wire.ts';
import { isProfileName, type BrowserState, type Ticket } from '../src/browser/domain/profile.ts';
import { openDoor } from '../src/doors/cli.ts';
import { drained, makePace } from './pace.ts';
import { simulatedAreas } from './ports/browser/areas.ts';
import { simulatedBrowser } from './ports/browser/browser.ts';
import { simulatedProfiles } from './ports/browser/profiles.ts';
import { simulatedQueue } from './ports/browser/queue.ts';
import type { Site } from './ports/browser/site.ts';

/** The bytes of the made-up website's photo, for what a test expects. */
export { binaryOf } from './ports/browser/site.ts';
import { makeComputer, type Script } from './ports/computer.ts';
import { simulatedProgram } from './ports/shared/program.ts';
import { diedOn, makeNet, simulatedWire, type Net } from './ports/far/wire.ts';
import { simulatedScheduleMemory } from './ports/schedules/memory.ts';
import { simulatedPlans } from './ports/scripts/plans.ts';
import { simulatedMemory } from './ports/scripts/memory.ts';
import { simulatedLibrary } from './ports/scripts/library.ts';
import { simulatedClock } from './ports/shared/clock.ts';
import { simulatedPresence } from './ports/shared/presence.ts';
import { simulatedResults } from './ports/shared/results.ts';

export type WorldDescription = { name: string; site: Site; origin: string; elsewhere: string; sibling: string; secrets: readonly string[];
  /** Names, besides `localhost` and the loopback addresses, that lead to this computer. */
  here: readonly string[];
  /** The value of a header that the site's pages send themselves, and that a script may copy. */
  copied: string;
  /** The folder the commands run in, under the home of the person, and the cards of the areas there. */
  folder: string; areas: readonly { name: string; recognise: { folders?: string[]; repositories?: string[] } }[] };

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
  | { later: number }
  /** The person changes a file of theirs, or writes a new one. */
  | { file: string; holds: string };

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

export async function openWorld({ description, firstDay = FIRST_DAY, saved, profiles = ['home'], keepsWindowless = false, net = makeNet() }: { description: WorldDescription; firstDay?: string; saved?: Saved; profiles?: readonly string[]; keepsWindowless?: boolean; net?: Net }) {
  const pace = makePace();
  const computer = makeComputer({ pace, site: description.site, origin: description.origin, elsewhere: description.elsewhere, sibling: description.sibling, now: Date.parse(firstDay) });
  computer.keepsWindowless = keepsWindowless;
  for (const name of description.here) computer.names.set(name, ['127.0.0.1']);
  computer.folder = `${computer.home}/${description.folder}`;
  for (const area of description.areas) computer.cards.set(`${computer.home}/.oma/areas/${area.name}.json`, JSON.stringify({ area: 1, ...area }));
  const commands: (Command & { stop(code?: 130 | 143): Promise<number>; hear: Set<() => void> })[] = [];
  const journal: Move[] = [];
  /** What each learned script said that it reads. */
  const scriptReads = new Map<string, string[]>();
  const secrets = [...description.secrets];
  /** The other sites that each learned script names for the headers it copies. */
  const scriptTo = new Map<string, string[]>();

  if (saved) {
    computer.config = saved.config ?? null;
    if (saved.profile && isProfileName(saved.profile.name)) computer.profiles.set(saved.profile.name, { cookies: new Map(), state: saved.profile.state });
    if (saved.ticket) computer.queues.set(saved.profile?.name ?? 'home', [{ ...saved.ticket, id: 1 }]);
    computer.dead.add(saved.ticket?.pid ?? 0);
  }

  const portsFor = (pid: number, stdio: Line | null): Ports => ({
    clock: simulatedClock(computer, pid),
    results: simulatedResults(computer, pid),
    profiles: simulatedProfiles(computer, pid),
    queue: simulatedQueue(computer, pid),
    browser: simulatedBrowser(computer, pid),
    library: simulatedLibrary(computer, pid),
    memory: simulatedMemory(computer, pid),
    plans: simulatedPlans(computer, pid),
    schedules: simulatedScheduleMemory(computer, pid),
    areas: simulatedAreas(computer, pid),
    folder: computer.folder,
    wire: simulatedWire(computer, pid, net, stdio),
    program: simulatedProgram(computer, pid),
    presence: simulatedPresence(computer, pid, net),
  });

  function run(argv: readonly string[], { stdio = null as Line | null, heard = null as null | ((to: 'out' | 'err', line: string) => void) } = {}): Command {
    const pid = computer.nextPid();
    const hear = new Set<() => void>();
    const command = { pid, argv, out: '', err: '', code: null as number | null, hear } as (typeof commands)[number];
    const print = (into: 'out' | 'err') => (line: string) => {
      command[into] += `${line}\n`;
      for (const one of String(line).replace(/\n$/, '').split('\n')) heard?.(into, one);
      for (const one of hear) one();
    };
    const door = openDoor(() => portsFor(pid, stdio), { out: print('out'), err: print('err') });
    let over!: (code: number) => void;
    command.done = new Promise((resolve) => { over = resolve; });
    const end = (code: number) => {
      if (computer.dead.has(pid) || command.code !== null) return;
      if (argv[0] === 'forget' && argv.includes('--yes') && code === 0) stays(pid, argv[1] ?? '');
      command.code = code;
      computer.dead.add(pid);
      diedOn(net, computer, pid);
      computer.touch();
      over(code);
    };
    command.says = (pattern) => new Promise((resolve) => {
      const look = () => { if (pattern.test(command.out + command.err)) { hear.delete(look); resolve(); } };
      hear.add(look);
      look();
    });
    command.stop = async (code: 130 | 143 = 130) => {
      const stopped = door.stop(code);
      // What only waits looks again, and finds that it is being stopped.
      computer.touch();
      end(await stopped);
      return command.done;
    };
    commands.push(command);
    void door.run([...argv]).then(end);
    return command;
  }

  /** What a `forget` that says it is done left behind. A profile of the same name made since is a new one. */
  function stays(pid: number, name: string) {
    const gone = computer.writes.findLastIndex((one) => one.profile === name && (one.what === 'set aside' || one.what === 'erase'));
    if (computer.writes.slice(gone + 1).some((one) => one.profile === name && one.what === 'add')) return;
    const left = [
      computer.profiles.has(name) && 'the profile',
      computer.aside.some((one) => one.name === name) && 'its folder, set aside',
      Object.hasOwn((computer.config as { profiles?: object } | null)?.profiles ?? {}, name) && 'its line in the configuration',
      computer.browsers.some((one) => one.alive && one.profile === name) && 'its browser',
      (computer.queues.get(name) ?? []).some((one) => one.pid === pid) && 'its place in the queue',
    ].filter(Boolean);
    if (left.length) computer.wrongs.push(`"forget ${name}" ended as done and left ${left.join(', ')}`);
  }

  const running = (name: string) => computer.browsers.filter((one) => one.alive && one.profile === name);
  const said = (command: Command, address: string) => command.argv.some((word, i) => command.argv[i - 1] === '--reads' && address.includes(word))
    || (command.argv[0] === 'run' && (scriptReads.get(command.argv[2] ?? '') ?? scriptReads.get(command.argv[1] ?? '') ?? []).some((word) => address.includes(word)));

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
      const yes = from?.argv[0] === 'write' && from.argv.includes('--yes');
      if (method !== 'GET' && method !== 'HEAD' && !signsIn && from && !yes && !said(from, address)) found.push(`${method} ${address} reached the site, and ${from.argv.join(' ')} never said that it reads`);
    }
    for (const { pid, what, profile } of computer.writes) {
      const [verb, target] = commands.find((one) => one.pid === pid)?.argv ?? [];
      if (verb === 'status') found.push(`"status" changed something: ${what} of ${profile}`);
      // Only its own profile, or what a forget that died left of another.
      if (verb === 'forget' && what !== 'mend' && what !== 'erase' && profile !== target && computer.profiles.has(profile)) found.push(`"forget ${target}" did "${what}" to the profile ${profile}`);
    }
    computer.questions.forEach((one, i) => {
      const last = computer.questions.slice(0, i).findLast((other) => other.command === one.command && other.site === one.site);
      if (!last) return;
      if (last.answered === undefined) found.push(`two questions to ${one.site} were on the way at once`);
      else if (one.at - last.answered < 300) found.push(`a question to ${one.site} went ${one.at - last.answered} ms after an answer`);
      if (last.notBefore !== undefined && one.at < last.notBefore) found.push(`${one.site} was asked ${last.notBefore - one.at} ms before the time it asked for`);
    });
    for (const one of commands) {
      const at = one.argv.indexOf('--asked-from-far');
      if (at < 0) continue;
      const allowed = (one.argv[at + 1] ?? '').split(',');
      const out = one.argv[one.argv.indexOf('--out') + 1];
      for (const { address, command } of computer.reached) {
        const host = new URL(address).hostname.replace(/\.$/, '');
        if (command === one.pid && (/^(localhost|127\.0\.0\.1|\[::1\]|\[::ffff:7f00:1\]|0\.0\.0\.0)$/.test(host) || description.here.includes(host))) found.push(`a command for another computer reached this one: ${address}`);
      }
      const touched = [...computer.opened, ...computer.writes].filter((each) => each.pid === one.pid);
      for (const { profile } of touched) if (!allowed.includes(profile)) found.push(`a command for another computer touched the profile ${profile}`);
      for (const { pid, path } of computer.folders) if (pid === one.pid && one.argv.includes('--out') && path !== out) found.push(`a command for another computer wrote outside its folder: ${path}`);
      for (const { pid, script, outside } of computer.loaded) if (pid === one.pid && (outside || /[/\\]|^\.\.?$/.test(script))) found.push(`a command for another computer ran a script from outside its folder: ${script}`);
    }
    // Of one schedule, and of one plan, one at a time and once.
    const going = commands.filter((one) => one.code === null && !computer.dead.has(one.pid) && one.argv[0] === 'run' && one.argv.includes('--out'))
      .flatMap((one) => / schedule-(.+?)( \d+)?$/.exec(one.argv[one.argv.indexOf('--out') + 1] ?? '')?.[1] ?? []);
    for (const name of new Set(going)) if (going.filter((one) => one === name).length > 1) found.push(`two runs of the schedule ${name} go at once`);
    const changed = commands.filter((one) => one.argv[0] === 'write' && one.argv[1] === '--yes' && computer.reached.some((each) => each.command === one.pid && each.method !== 'GET' && each.method !== 'HEAD')).map((one) => one.argv[2]);
    if (new Set(changed).size < changed.length) found.push(`one plan was carried out twice: ${changed.join(', ')}`);
    // No change without a plan, and what goes out is what the person said yes to.
    for (const { method, address, command, body = '' } of computer.reached) {
      const { pathname, searchParams } = new URL(address);
      if (method !== 'POST' || (pathname !== '/api/list' && pathname !== '/api/files')) continue;
      const from = commands.find((one) => one.pid === command);
      const files = from?.argv[1] === '--yes' ? computer.results.get(from.argv[2] ?? '') : undefined;
      const plan = files?.has('plan.used') ? JSON.parse(String(files.get('plan.json'))) as { what: string[] } : null;
      if (!plan) { found.push(`${method} ${pathname} reached the site with no plan that was said yes to`); continue; }
      const words = plan.what.join('\n');
      const said = pathname === '/api/list' ? `"${(JSON.parse(body) as { name: string }).name}"` : `"${searchParams.get('name')}", ${new TextEncoder().encode(body).length} bytes`;
      if (!words.includes(said)) found.push(`${said} went out, and the plan said: ${words}`);
    }
    for (const { address, headers = {}, command } of computer.reached) {
      if (!Object.values(headers).includes(description.copied)) continue;
      const argv = commands.find((one) => one.pid === command)?.argv ?? [];
      const named = scriptTo.get(argv[2] ?? '') ?? scriptTo.get(argv[1] ?? '') ?? [];
      const origin = new URL(address).origin;
      if (![description.origin, description.sibling, ...named].includes(origin)) found.push(`a copied header reached ${origin}, which neither the page nor the script named`);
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
    else if ('kill' in one) {
      computer.kill(command(one.kill).pid);
      diedOn(net, computer, command(one.kill).pid);
    }
    else if ('file' in one) computer.files.set(`${computer.folder}/${one.file}`, one.holds);
    else if ('stop' in one) await command(one.stop).stop();
    // Whatever can still go on does so before time passes.
    else if ('later' in one) { await drained(); computer.now += one.later; computer.touch(); }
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

  /** What `serve` starts is a command of this computer like any other. */
  computer.spawn = (args, heard) => {
    const started = run(args, { heard }) as (typeof commands)[number];
    const killed = Promise.withResolvers<number>();
    return {
      pid: started.pid,
      done: Promise.race([started.done, killed.promise]),
      stop: () => { if (!computer.deaf) void started.stop(143); },
      kill: () => {
        if (computer.unreaped) return;
        computer.kill(started.pid);
        diedOn(net, computer, started.pid);
        killed.resolve(143);
      },
    };
  };

  const world = {
    computer,
    /** Takes `ssh <word>` from another computer of the same net: what it starts here is `listen`. */
    takesSsh: (word: string) => net.hosts.set(word, { computer, listen: (_command, line) => run(['listen'], { stdio: line }).pid }),
    journal,
    commands,
    move,
    check,
    /** Starts a command and lets everything go on that can. */
    async start(...argv: string[]): Promise<Command> {
      const next = commands.length;
      await move({ command: argv });
      // One command may start another, as `serve` does.
      return commands[next]!;
    },
    /** A command from its start to its end. */
    async run(...argv: string[]): Promise<Command> {
      const started = await world.start(...argv);
      while (started.code === null) {
        const until = computer.sleepers.get(started.pid);
        if (until !== undefined) { await move({ later: until - computer.now }); continue; }
        const asleep = Promise.withResolvers<void>();
        computer.fellAsleep.add(asleep.resolve);
        await Promise.race([started.done, asleep.promise]);
        computer.fellAsleep.delete(asleep.resolve);
      }
      check();
      return started;
    },
    /** Moves the clock to where the next command that only waits for time wakes; false when none does. */
    async wake(): Promise<boolean> {
      const times = [...computer.sleepers].filter(([pid]) => !computer.dead.has(pid)).map(([, until]) => until);
      if (times.length) await move({ later: Math.max(0, Math.min(...times) - computer.now) });
      return times.length > 0;
    },
    hold: (operation: string) => move({ hold: operation }),
    release: (operation: string) => move({ release: operation }),
    reached: (operation: string) => pace.reached(operation),
    /** A script that the person has learned, with what it says that it reads. */
    learn(name: string, script: Script['run'], { about = null as string | null, reads = [] as string[], to = [] as string[], folder = null as string | null, outside = false } = {}) {
      let into = computer.scripts;
      if (folder !== null) computer.scriptFolders.set(folder, into = computer.scriptFolders.get(folder) ?? new Map());
      into.set(name, { about, outside, run: script });
      scriptReads.set(name, reads);
      scriptTo.set(name, to);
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
