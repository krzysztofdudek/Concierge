// The browser is its own process, outliving the command that started it; commands attach to it and only ever
// disconnect. What is needed to attach again is in `concierge.json` in its profile.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { lookup } from 'node:dns/promises';
import { get } from 'node:http';
import { createRequire } from 'node:module';
import { networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import type { Browser as Chromium, BrowserContext, CDPSession, Frame, Page, Request, Response } from 'playwright-core';
import type { Clock } from '../../../shared/ports/clock.ts';
import { carried } from '../../../shared/domain/environment.ts';
import { startOf } from '../queue/disk.ts';
import { isZombie, namesFolder, type BrowserState, type Owner } from '../../domain/profile.ts';
import type { Answered, Browser, Heard, Only, Session, Tab } from '../../ports/browser.ts';

const alive = (pid: number): boolean => {
  try { process.kill(pid, 0); } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM'; // not ours to signal, yet there
  }
  // Where no init reaps, one that ended stays in the list of processes.
  if (process.platform !== 'linux') return true;
  try { return !isZombie(readFileSync(`/proc/${pid}/stat`, 'utf8')); } catch {
    return false; // it went meanwhile
  }
};

// A process id can be given to another program after ours is gone.
function isOurs(pid: number | undefined, folder: string): boolean {
  if (!pid || !alive(pid)) return false;
  try { return namesFolder(execFileSync('ps', ['-ww', '-o', 'command=', '-p', String(pid)], { encoding: 'utf8' }), folder); } catch {
    return false; // ps fails when the process went meanwhile
  }
}

/** Null for a file that is not there, or is empty or half. */
function readJson<T extends object>(file: string): T | null {
  try { return JSON.parse(readFileSync(file, 'utf8')) as T; } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT' || e instanceof SyntaxError) return null;
    throw e;
  }
}

// Whole or not at all: a command that is killed while it writes leaves what was there.
function writeJson(file: string, value: unknown) {
  writeFileSync(`${file}.${process.pid}.tmp`, JSON.stringify(value), { mode: 0o600 });
  renameSync(`${file}.${process.pid}.tmp`, file);
}

const addressIn = (folder: string): string | null => {
  const file = join(folder, 'DevToolsActivePort');
  const lines = existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n') : [];
  return lines.length === 2 ? `ws://127.0.0.1:${lines[0]}${lines[1]}` : null;
};

/** A browser that runs on the folder of a profile, found by its command line. Its helpers carry `--type=`. */
function found(folder: string): BrowserState | null {
  for (const line of execFileSync('ps', ['-axww', '-o', 'pid=,command='], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\n')) {
    const [, pid, command = ''] = /^\s*(\d+) (.*)$/.exec(line) ?? [];
    if (pid && namesFolder(command, folder) && !command.includes(' --type=')) return { pid: Number(pid), window: !command.includes(' --headless'), ws: addressIn(folder) };
  }
  return null;
}

// An agent program ends what it saw below its own processes while a command ran. So this shell, in a session of its own,
// starts Chromium and ends at once: Chromium is then nobody's child that leads back here.
const DETACHED = '"$0" "$@" </dev/null >/dev/null 2>&1 & echo $!';

/** The process id, or 0 when it could not be started. */
function startDetached(executable: string, args: string[], env: Record<string, string>): Promise<number> {
  const shell = spawn('/bin/sh', ['-c', DETACHED, executable, ...args], { detached: true, stdio: ['ignore', 'pipe', 'ignore'], env });
  let said = '';
  shell.stdout.on('data', (part) => { said += part; });
  return new Promise((done) => {
    shell.on('error', () => done(0));
    shell.on('close', () => done(Number(said.trim()) || 0));
  });
}

/** Whether a process that is no child of ours has ended. Its number may be another's by now, which its start tells. */
function watch(pid: number, clock: Clock): () => boolean {
  let start: string | null = null;
  // No number is given out twice within seconds, and on a Mac each question starts a program.
  let due = clock.now() + 5000;
  return () => {
    if (!pid || !alive(pid)) return true;
    if (clock.now() < due) return false;
    due = clock.now() + 5000;
    const now = startOf(pid);
    start ??= now;
    return now !== null && now !== start;
  };
}

/** Whether a running Chromium has the folder, by the lock it keeps there, which names the computer and the process. */
function held(folder: string): boolean {
  let lock: string;
  try { lock = readlinkSync(join(folder, 'SingletonLock')); } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw e;
  }
  return alive(Number(lock.slice(lock.lastIndexOf('-') + 1)));
}

// No keyring of the computer is asked: on a Mac that would open a window of the system.
const KEYRING = process.platform === 'darwin' ? '--use-mock-keychain' : '--password-store=basic';

// Why it could not begin stands only in what it prints, so it is started once more, without a window, to hear that.
function whyNot(executable: string, folder: string, env: Record<string, string>): string | null {
  let said = '';
  try { execFileSync(executable, [`--user-data-dir=${folder}`, KEYRING, '--headless', '--dump-dom', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'], timeout: 10_000, env }); } catch (e) {
    said = String((e as { stderr?: unknown }).stderr); // any failure is fine: this only looks for a reason to name
  }
  const library = /error while loading shared libraries: ([^:\s]+)/.exec(said)?.[1];
  if (library) return `Chromium lacks system libraries, ${library} among them: run "sudo npx playwright-core install-deps chromium" in the folder of Concierge`;
  if (/No usable sandbox/.test(said)) return `Chromium has no sandbox it may use: let it make user namespaces, on Ubuntu with an AppArmor rule that allows "userns" for ${executable}, elsewhere with the system's setting for user namespaces (sysctl kernel.unprivileged_userns_clone=1, user.max_user_namespaces above 0)`;
  if (/Running as root/.test(said)) return 'Chromium has no sandbox it may use as root: run concierge as an ordinary user';
  return null;
}

// Outside a Mac, Chromium drops session cookies with the last tab unless the profile itself says to go on where it left off;
// the switch --restore-last-session does not count for that.
function goOnWhereItLeftOff(folder: string) {
  const file = join(folder, 'Default', 'Preferences');
  const kept = existsSync(file) ? readJson<{ session?: object }>(file) : {};
  if (!kept) return;
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  // It would bring the tabs back too, and only once a first tab is opened, after they were closed. The sign-ins are not in there.
  for (const kind of ['Sessions', 'Sessions_Encrypted']) rmSync(join(folder, 'Default', kind), { recursive: true, force: true });
  writeJson(file, { ...kept, session: { ...kept.session, restore_on_startup: 1 } });
}

/** Whether the browser at this address says that it is the one of this address. */
const answers = (ws: string): Promise<boolean> => new Promise((done) => {
  const asked = get(`http://${new URL(ws).host}/json/version`, { timeout: 10_000 }, (response) => {
    let text = '';
    response.on('data', (part) => { text += part; });
    response.on('end', () => done(text.includes(new URL(ws).pathname)));
  });
  asked.on('timeout', () => asked.destroy());
  asked.on('error', () => done(false));
});

/** What an ordinary desktop Chrome of this version on this system calls itself; a Chromium without a window says "Headless" otherwise. */
function ordinaryAgent(): string {
  // Concierge's Chromium is the one this `playwright-core` names, so its version stands here without starting anything.
  const listed = join(dirname(createRequire(import.meta.url).resolve('playwright-core/package.json')), 'browsers.json');
  const { browsers } = JSON.parse(readFileSync(listed, 'utf8')) as { browsers: { name: string; browserVersion?: string }[] };
  const major = browsers.find((one) => one.name === 'chromium')?.browserVersion?.split('.')[0];
  // Chrome itself names no newer system than these, whatever it runs on.
  const system = process.platform === 'darwin' ? 'Macintosh; Intel Mac OS X 10_15_7' : 'X11; Linux x86_64';
  return `Mozilla/5.0 (${system}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
}

// Each puts something on the screen of the person by itself; the reasons stand in docs/architecture.md.
// Chromium reads only the last --disable-features, so all of them go into one.
const OFF = ['DestroyProfileOnBrowserClose', 'OmniboxEverywhere', 'Glic', 'Dictation', 'MemoryBanks', 'HardwareMediaKeyHandling', 'Translate'];

const originOf = (address: string): string | null => (URL.canParse(address) ? new URL(address).origin : null);
const firstLine = (e: unknown): string => String((e as Error).message).split('\n')[0] ?? '';
const DULL = new Set(['image', 'stylesheet', 'font', 'script', 'media', 'manifest']);

export type ChromiumOptions = {
  home: string;
  /** Where Concierge's own Chromium lies. */
  browsers: string;
  clock: Clock;
  /** The environment of the command, of which Chromium gets only what it needs. */
  env: NodeJS.ProcessEnv;
  /** How long nothing must be asked for before a page counts as loaded. */
  quietMs?: number;
  /** How long a click waits for something that shows its words. */
  clickMs?: number;
  /** Stands for Chromium where only its process matters. */
  executable?: string;
};

export function chromiumBrowser({ home, browsers, clock, env: given, quietMs = 500, clickMs = 20_000, executable }: ChromiumOptions): Browser {
  const environment = carried(given, process.platform === 'linux');
  const folderOf = (profile: string) => join(home, 'data', 'local', 'profiles', profile);
  const stateOf = (profile: string) => join(folderOf(profile), 'concierge.json');
  const tabsOf = (profile: string) => join(folderOf(profile), 'tabs');
  /** Beside the profiles, for `status`, which starts nothing. */
  const failureFile = join(home, 'data', 'local', 'chromium-cannot-start.json');

  /** What is written down; when that cannot be read, what runs. */
  function readState(profile: string): BrowserState | null {
    const written = readJson<BrowserState>(stateOf(profile));
    if (written?.pid) return written;
    if (!existsSync(stateOf(profile))) return null;
    const running = found(folderOf(profile));
    if (running) writeJson(stateOf(profile), running);
    else rmSync(stateOf(profile), { force: true });
    return running;
  }

  async function playwright() {
    process.env.PLAYWRIGHT_BROWSERS_PATH = browsers;
    return (await import('playwright-core')).chromium;
  }

  async function chromiumPath(note: (line: string) => void) {
    if (executable) return executable;
    const chromium = await playwright();
    if (!existsSync(chromium.executablePath())) {
      note(`fetching Chromium into ${browsers} (once)`);
      const cli = join(dirname(createRequire(import.meta.url).resolve('playwright-core/package.json')), 'cli.js');
      execFileSync(process.execPath, [cli, 'install', '--no-shell', 'chromium'], { stdio: ['ignore', 2, 2] });
    }
    return chromium.executablePath();
  }

  async function end(profile: string, browser?: Chromium) {
    const folder = folderOf(profile);
    const state = readState(profile);
    if (!state) return false;
    // A start of it that still waits must not take this for Chromium failing by itself.
    writeJson(stateOf(profile), { ...state, ending: true } satisfies BrowserState);
    if (browser) {
      try { await (await browser.newBrowserCDPSession()).send('Browser.close'); } catch { /* it went while answering */ }
    } else if (isOurs(state.pid, folder)) process.kill(state.pid, 'SIGTERM');
    await clock.wait(() => !alive(state.pid), clock.now() + 10_000);
    if (isOurs(state.pid, folder)) {
      process.kill(state.pid, 'SIGKILL');
      await clock.wait(() => !alive(state.pid), clock.now() + 10_000);
    }
    rmSync(stateOf(profile), { force: true });
    return true;
  }

  async function attach(state: BrowserState & { ws: string }) {
    const chromium = await playwright();
    // Without a name from us Playwright makes one, and on a Mac starts a program for that in every command.
    try { return await chromium.connectOverCDP(state.ws, { timeout: 10_000, headers: { 'User-Agent': 'concierge' } }); } catch {
      return null; // nothing answers there: the caller asks whether the process is still ours
    }
  }

  return {
    async running(profile) {
      const state = readState(profile);
      if (!state?.ws) return null;
      const browser = await attach({ ...state, ws: state.ws });
      if (browser) return session(browser, state.window, tabsOf(profile), clock, { quietMs, clickMs });
      if (isOurs(state.pid, folderOf(profile))) return { silent: state.pid };
      rmSync(stateOf(profile), { force: true });
      return null;
    },

    async look(profile) {
      const written = readJson<BrowserState>(stateOf(profile));
      const state = written?.pid ? written : existsSync(stateOf(profile)) ? found(folderOf(profile)) : null;
      if (!state?.ws) return 'none';
      if (await answers(state.ws)) return 'runs';
      return isOurs(state.pid, folderOf(profile)) ? { silent: state.pid } : 'none';
    },

    async fetched() {
      return executable !== undefined || existsSync((await playwright()).executablePath());
    },

    async start(profile, window, note, language) {
      const folder = folderOf(profile);
      // One whose start was cut is still written down, with no address to attach to.
      await end(profile);
      const exe = await chromiumPath(note);
      const portFile = join(folder, 'DevToolsActivePort');
      rmSync(portFile, { force: true });
      rmSync(tabsOf(profile), { recursive: true, force: true });
      if (process.platform !== 'darwin') goOnWhereItLeftOff(folder);
      const agent = window ? null : ordinaryAgent();
      const args = [
        `--user-data-dir=${folder}`,
        '--remote-debugging-port=0',
        '--no-first-run',
        '--no-default-browser-check',
        '--window-size=1440,900',
        // It then does not call itself automated, as the browser of the person does not.
        '--disable-blink-features=AutomationControlled',
        ...(agent ? [`--user-agent=${agent}`] : []),
        // `--lang` changes nothing a page sees, on a Mac or on Linux.
        ...(language ? [`--accept-lang=${language}`] : []),
        // Without it Chromium drops session cookies when it ends.
        '--restore-last-session',
        // DestroyProfileOnBrowserClose: a Mac otherwise unloads the profile with its last window, the session cookies of a
        // sign-in go, and nothing can attach.
        `--disable-features=${OFF.join(',')}`,
        KEYRING,
        ...(window ? ['about:blank'] : ['--headless', '--no-startup-window']),
        // Outside a Mac, Chromium quits with its last window; this keeps the process, as a Mac does by itself.
        ...(window && process.platform !== 'darwin' ? ['--keep-alive-for-test'] : []),
      ];
      // On Linux dates and numbers follow this and not the argument.
      const env = language && process.platform === 'linux' ? { ...environment, LANGUAGE: language } : environment;
      const write = (pid: number, ws: string | null) => writeJson(stateOf(profile), { pid, window, ws } satisfies BrowserState);
      // Without a number yet: a command that is killed here leaves a browser that is found by its command line.
      write(0, null);
      const pid = await startDetached(exe, args, env);
      write(pid, null);
      const gone = watch(pid, clock);
      let address = '';
      let ended = false;
      await clock.wait(() => {
        ended = gone();
        address = addressIn(folder) ?? '';
        return address !== '' || ended;
      }, clock.now() + 30_000);
      if (address) { write(pid, address); rmSync(failureFile, { force: true }); return true; }
      const written = readJson<BrowserState>(stateOf(profile));
      const cut = written?.pid !== pid || written.ending === true;
      if (!ended && isOurs(pid, folder)) process.kill(pid, 'SIGKILL');
      rmSync(stateOf(profile), { force: true });
      // One that is there after all ended no start for want of anything.
      const why = ended && !cut && !held(folder) ? whyNot(exe, folder, environment) : null;
      if (why) { note(why); writeJson(failureFile, { why }); } else rmSync(failureFile, { force: true });
      return false;
    },

    async failure() {
      return readJson<{ why?: string }>(failureFile)?.why ?? null;
    },

    async resolve(host) {
      const own = Object.values(networkInterfaces()).flatMap((one) => one ?? []).map((one) => one.address);
      try {
        return { at: (await lookup(host.replace(/^\[|\]$/g, ''), { all: true })).map((one) => one.address), own };
      } catch {
        return { at: [], own }; // a name that leads nowhere is an answer of the world
      }
    },

    async end(profile) {
      const state = readState(profile);
      const browser = state?.ws ? await attach({ ...state, ws: state.ws }) : null;
      return end(profile, browser ?? undefined);
    },
  };
}

/**
 * Closes every window that the tabs of these names opened, also one that the browser has not reported yet. It goes while
 * the tabs still stand, and the last opened first: a window forgets who opened it once that one is closed.
 */
async function closeOpened(context: BrowserContext, names: string[]) {
  const talk = await (context.browser() as Chromium).newBrowserCDPSession();
  const gone = new Map<string, () => void>();
  talk.on('Target.targetDestroyed', ({ targetId }) => gone.get(targetId)?.());
  await talk.send('Target.setDiscoverTargets', { discover: true });
  const closed = new Set<string>();
  for (;;) {
    const pages = (await talk.send('Target.getTargets')).targetInfos.filter((one) => one.type === 'page');
    const under = [...names];
    for (let at = 0; at < under.length; at++) for (const one of pages) if (one.openerId === under[at] && !under.includes(one.targetId)) under.push(one.targetId);
    const next = under.reverse().find((name) => !names.includes(name) && !closed.has(name));
    if (!next) break;
    closed.add(next);
    const destroyed = new Promise<void>((done) => gone.set(next, done));
    await talk.send('Target.closeTarget', { targetId: next });
    await destroyed;
  }
  await talk.detach();
}

type Waits = { quietMs: number; clickMs: number };

/**
 * Which windows are a tab's. The browser forgets who opened a window once that one has closed, and then says nothing of
 * it to whoever follows the pages, so each opener is written down as the window is made.
 */
async function familyOf(context: BrowserContext, root: string) {
  // Only the browser's own session hears every request: a page's misses frames of other sites and new windows.
  const talk = await (context.browser() as Chromium).newBrowserCDPSession();
  const openers = new Map<string, string | null>();
  const note = ({ targetInfo: one }: { targetInfo: { targetId: string; type: string; openerId?: string } }) => {
    if (one.type === 'page' && !openers.get(one.targetId)) openers.set(one.targetId, one.openerId ?? null);
  };
  talk.on('Target.targetCreated', note);
  talk.on('Target.targetInfoChanged', note);
  await talk.send('Target.setDiscoverTargets', { discover: true });
  return {
    talk,
    knows: (name: string) => openers.has(name),
    /** True also where it cannot be told. */
    holds(name: string): boolean {
      for (let one: string | null = name; one !== root; one = openers.get(one) as string | null) {
        if (one === null) return false;
        if (!openers.has(one)) return true;
      }
      return true;
    },
  };
}

type Family = Awaited<ReturnType<typeof familyOf>>;

// The browser's own name for a tab, the same to every command that attaches.
async function targetOf(context: BrowserContext, page: Page): Promise<string> {
  const talk = await context.newCDPSession(page);
  const { targetInfo } = await talk.send('Target.getTargetInfo');
  await talk.detach();
  return targetInfo.targetId;
}

/** One file for each tab that belongs to a command, named by the tab. */
async function writeDown(tabs: string, context: BrowserContext, page: Page, owner: Owner) {
  const file = join(tabs, await targetOf(context, page));
  mkdirSync(tabs, { recursive: true, mode: 0o700 });
  writeJson(file, owner);
  page.on('close', () => rmSync(file, { force: true }));
}

function session(browser: Chromium, window: boolean, tabs: string, clock: Clock, waits: Waits): Session {
  const context = browser.contexts()[0] as BrowserContext;
  const restored = context.pages();
  return {
    window,
    async tab(owner) {
      const page = await context.newPage();
      const family = await familyOf(context, await targetOf(context, page));
      if (!owner) return tabOf(context, page, family, clock, waits);
      await writeDown(tabs, context, page, owner);
      // A window that the tab opens is its command's too.
      return tabOf(context, page, family, clock, waits, (popup) => void writeDown(tabs, context, popup, owner).catch(() => { /* it closed at once */ }));
    },
    async closeAbandoned(lives) {
      if (!existsSync(tabs)) return;
      const written = readdirSync(tabs).filter((name) => !name.endsWith('.tmp'));
      const open = new Map<string, Page>();
      for (const page of context.pages()) {
        const target = await targetOf(context, page).catch(() => null /* it closed meanwhile */);
        if (target) open.set(target, page);
      }
      for (const name of written) {
        const page = open.get(name);
        const owner = readJson<Owner>(join(tabs, name));
        if (page && owner && (await lives(owner))) continue;
        if (page && owner) await page.close().catch(() => { /* gone already */ });
        rmSync(join(tabs, name), { force: true });
      }
    },
    tabCount: () => context.pages().length,
    async closeRestored() {
      // A tab that is gone already is as closed as it gets.
      await Promise.all(restored.map((page) => page.close().catch(() => { /* gone already */ })));
    },
    closed: () => new Promise((closed) => {
      const look = () => { if (!browser.isConnected() || !context.pages().length) closed(); };
      const follow = (page: Page) => page.on('close', look);
      context.pages().forEach(follow);
      context.on('page', follow);
      browser.on('disconnected', look);
      look();
    }),
    async leave() {
      await browser.close().catch(() => { /* it is gone already */ });
    },
  };
}

/** Runs inside the page: it is written into it as text, so it may use nothing from outside itself. */
async function inPage(to: string, init: RequestInit, packed: string | null, binary: boolean) {
  try {
    const response = await fetch(to, packed === null ? init : { ...init, body: Uint8Array.from(atob(packed), (c) => c.charCodeAt(0)) });
    const about = { came: true as const, status: response.status, address: response.url, headers: Object.fromEntries(response.headers) };
    if (!binary) return { ...about, text: await response.text(), packed: null };
    const all = new Uint8Array(await response.arrayBuffer());
    let text = '';
    // In pieces: a call takes only so many arguments.
    for (let at = 0; at < all.length; at += 0x8000) text += String.fromCharCode(...all.subarray(at, at + 0x8000));
    return { ...about, text: '', packed: btoa(text) };
  } catch (e) {
    return { came: false as const, why: (e as Error).message }; // the browser would not send it
  }
}

// Names one question apart from another on the same page.
let questions = 0;

function tabOf(context: BrowserContext, page: Page, family: Family, clock: Clock, { quietMs, clickMs }: Waits, opened: (popup: Page) => void = () => {}): Tab {
  const own = new Set<Page>();
  // Asked while the page is there: once it is closed it can no longer say its name.
  const names: Promise<string | null>[] = [];
  const open = new Set<Request>();
  let changed = clock.now();
  let fence: { allows(address: string): Promise<boolean>; kept(address: string, page: boolean): void } | null = null;
  let only: Only | undefined;
  const follow = (one: Page) => {
    if (own.has(one)) return;
    own.add(one);
    names.push(targetOf(context, one).catch(() => null /* it closed at once */));
    one.on('popup', adopt);
    const over = (request: Request) => { open.delete(request); changed = clock.now(); };
    one.on('request', (request) => { open.add(request); changed = clock.now(); });
    one.on('requestfinished', over);
    one.on('requestfailed', over);
    if (fence) void watched(one, fence).catch(() => { /* it closed at once */ });
  };
  const adopt = (popup: Page) => {
    if (own.has(popup)) return;
    follow(popup);
    opened(popup);
  };
  // One whose opener has closed is no popup of any page any more.
  const arrived = (one: Page) => void targetOf(context, one).then((name) => { if (family.holds(name)) adopt(one); }).catch(() => { /* it closed at once */ });
  follow(page);
  context.on('page', arrived);


  /**
   * Whether the request of this frame or worker comes from a tab that is not of this one: a person's, or another
   * command's. A frame of another site has a session of its own; a service or shared worker asks under its own name and
   * serves every tab of its site.
   */
  async function theirs(talk: CDPSession, frame: string | undefined) {
    const { targetInfos } = await talk.send('Target.getTargets');
    const worker = targetInfos.find((one) => one.targetId === frame && one.type.endsWith('_worker'));
    for (const other of context.pages()) {
      if (own.has(other) || family.holds(await targetOf(context, other))) continue;
      if (worker) {
        if (other.frames().some((one) => originOf(one.url()) === originOf(worker.url))) return true;
        continue;
      }
      for (const one of other.frames()) {
        // A frame of the same site has none, and stands in the tree of the one around it.
        const session = await context.newCDPSession(one).catch(() => null /* any refusal means that it has no session */);
        if (!session) continue;
        type Tree = { frame: { id: string }; childFrames?: Tree[] };
        const holds = (tree: Tree): boolean => tree.frame.id === frame || (tree.childFrames ?? []).some(holds);
        const found = holds((await session.send('Page.getFrameTree')).frameTree);
        await session.detach();
        if (found) return true;
      }
    }
    return false;
  }

  /**
   * Whether this tab or a window of it goes somewhere; null for what is no tab or window. A page whose navigation is
   * stopped answers nothing until it goes on, so only the browser is asked.
   */
  async function ourWindow(talk: CDPSession, frame: string | undefined): Promise<boolean | null> {
    if (frame !== undefined && family.knows(frame)) return family.holds(frame);
    const { targetInfos } = await talk.send('Target.getTargets');
    return targetInfos.some((one) => one.targetId === frame && one.type === 'page') ? true : null;
  }

  // What the requests do not show: a socket, and a file of this computer that a page is told to go to.
  async function watched(one: Page, { allows, kept }: NonNullable<typeof fence>) {
    one.on('framenavigated', (frame) => {
      if (!/^file:/i.test(frame.url())) return;
      kept(frame.url(), true);
      void one.close().catch(() => { /* gone already */ });
    });
    await one.routeWebSocket(/.*/, async (socket) => {
      if (await allows(socket.url())) { socket.connectToServer(); return; }
      kept(socket.url(), false);
      await socket.close();
    });
  }

  /** The frame is, or lies in, a frame of another site. `at` is where it is to go, when that is what is asked about. */
  const another = (frame: Frame, at?: string): boolean => {
    if (!only || !frame.parentFrame()) return false;
    for (let one: Frame | null = frame; one?.parentFrame(); one = one.parentFrame()) {
      const address = one === frame ? at ?? one.url() : one.url();
      if (/^https?:/i.test(address) && !only.opens(address)) return true;
    }
    return false;
  };
  // Between a click and the page that has settled after it.
  let clicking = false;

  const ids = new WeakMap<Request, number>();
  let next = 0;
  // A worker's request has no frame; one of another tab has a frame of another page.
  const pageOf = (request: Request): Page | null | undefined => {
    try { return request.frame().page(); } catch {
      return null; // no frame: a worker, or a window that is not known yet
    }
  };
  const heard = (request: Request): Heard | null => {
    const from = pageOf(request);
    if (from && !own.has(from)) return null;
    if (!ids.has(request)) ids.set(request, next++);
    let first = request;
    while (first.redirectedFrom()) first = first.redirectedFrom() as Request;
    return {
      id: ids.get(request) as number,
      method: request.method(),
      address: request.url(),
      dull: DULL.has(request.resourceType()),
      navigation: !!from && request.isNavigationRequest() && request.frame() === from.mainFrame(),
      foreign: !!from && another(request.frame(), request.isNavigationRequest() ? request.url() : undefined),
      first: first.url(),
      site: from ? originOf(from.url()) : null,
      headerNames: () => Object.keys(request.headers()),
      async headers() {
        return Object.fromEntries(Object.entries(await request.allHeaders()).filter(([name]) => !name.startsWith(':')));
      },
      body: () => request.postData(),
    };
  };
  const answered = (response: Response): Answered | null => {
    const request = heard(response.request());
    return request && {
      ...request,
      status: response.status(),
      type: (response.headers()['content-type'] ?? '').split(';')[0] ?? '',
      challenge: response.headers()['cf-mitigated'] ?? null,
      retryAfter: response.headers()['retry-after'] ?? null,
      text: () => response.text(),
    };
  };

  async function shown(frame: Frame) {
    for (let inner = frame; inner.parentFrame(); inner = inner.parentFrame() as Frame) {
      if (!(await (await inner.frameElement()).isVisible())) return false;
    }
    return true;
  }

  /**
   * The page follows a redirect itself, with the headers it was given. So the question is asked from a world of its own
   * in the page, under a name that the protocol gives back in each request's stack, and each of its steps is stopped
   * before it goes: one to where the headers may not go has them taken off; a body cannot be, so that step is not taken.
   * It is the page's session that hears the steps: the browser's own hears nothing of a document that was loaded before
   * it asked. The page's does not hear a service worker, so the question goes past it.
   */
  async function looked(address: string, init: object, packed: string | null, binary: boolean, headers: Record<string, string>, mayCarry: (address: string) => boolean, mayGo: (address: string) => boolean) {
    const talk = await context.newCDPSession(page);
    try {
      await talk.send('Network.enable');
      await talk.send('Network.setBypassServiceWorker', { bypass: true });
      const { frameTree } = await talk.send('Page.getFrameTree');
      const { executionContextId } = await talk.send('Page.createIsolatedWorld', { frameId: frameTree.frame.id });
      const name = `concierge:question-${++questions}`;
      const run = async (expression: string) => {
        const { result, exceptionDetails } = await talk.send('Runtime.evaluate', { expression: `${expression}\n//# sourceURL=${name}`, contextId: executionContextId, awaitPromise: true, returnByValue: true });
        if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
        return result.value as unknown;
      };
      // The address as the browser spells it, which is how a step of the question names it.
      const spelled = String(await run(`new Request(${JSON.stringify(address)}).url`).catch(() => address /* fetch will say why */)).split('#')[0];
      const method = (init as { method: string }).method.toUpperCase();

      type Stack = { callFrames: { url: string }[]; parent?: Stack };
      const stacks = new Map<string, PromiseWithResolvers<Stack | undefined>>();
      const stackOf = (id: string) => stacks.get(id) ?? stacks.set(id, Promise.withResolvers()).get(id)!;
      // A question that a preflight turns down is never stopped before it goes, so it is known from here too.
      const mine = new Set<string>();
      const ours = (stack: Stack | undefined): boolean => !!stack && (stack.callFrames.some((frame) => frame.url === name) || ours(stack.parent));
      talk.on('Network.requestWillBeSent', ({ requestId, initiator }) => {
        if (ours(initiator.stack)) mine.add(requestId);
        stackOf(requestId).resolve(initiator.stack);
      });
      const unallowedOnes = new Set<string>();
      talk.on('Network.loadingFailed', ({ requestId, corsErrorStatus, blockedReason }) => { if (corsErrorStatus || blockedReason === 'csp') unallowedOnes.add(requestId); });

      const given = new Set(Object.keys(headers).map((one) => one.toLowerCase()));
      let stopped = false;
      talk.on('Fetch.requestPaused', ({ requestId, networkId, request }) => void (async () => {
        const stop = () => { stopped = true; return talk.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }); };
        const stack = networkId === undefined ? undefined : await stackOf(networkId).promise;
        if (networkId === undefined || !mine.has(networkId)) {
          // One to the same address that nobody can be told to have sent may be the question.
          if (!stack && request.method === method && request.url === spelled && Object.keys(request.headers).some((one) => given.has(one.toLowerCase()))) return stop();
          return talk.send('Fetch.continueRequest', { requestId });
        }
        try {
          if (!mayGo(request.url)) return await stop();
          if (mayCarry(request.url)) return await talk.send('Fetch.continueRequest', { requestId });
          if (request.hasPostData) return await stop();
          const left = Object.entries(request.headers).filter(([one]) => !given.has(one.toLowerCase())).map(([one, value]) => ({ name: one, value }));
          await talk.send('Fetch.continueRequest', { requestId, headers: left });
        } catch {
          await stop(); // a step whose headers cannot be cleaned does not go
        }
      })().catch(() => { /* the request or the browser is gone */ }));
      await talk.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });

      const answer = await run(`(${inPage})(${JSON.stringify(address)}, ${JSON.stringify(init)}, ${JSON.stringify(packed)}, ${binary})`) as Awaited<ReturnType<typeof inPage>>;
      if (stopped) return { came: false as const, why: 'a step of it was stopped, so that the copied headers go nowhere they may not' };
      if (answer.came && !mine.size) return { came: false as const, why: 'its steps could not be looked at, so its answer is not taken' };
      const unallowed = !answer.came && [...mine].some((id) => unallowedOnes.has(id));
      return unallowed ? { ...answer, unallowed } : answer;
    } finally {
      await talk.detach().catch(() => { /* the browser is gone */ });
    }
  }

  async function settled() {
    // A page that never loads is read as far as it came.
    await page.waitForLoadState('load', { timeout: 15_000 }).catch(() => { /* never loads */ });
    const limit = clock.now() + 8000;
    changed = clock.now();
    await clock.wait(() => !open.size && clock.now() - changed >= quietMs, limit);
    clicking = false;
  }

  return {
    listen(listener) {
      const asked = (request: Request) => { const one = heard(request); if (one) listener.asked?.(one); };
      const answer = (response: Response) => { const one = answered(response); if (one) listener.answered?.(one); };
      context.on('request', asked);
      context.on('response', answer);
      return () => { context.off('request', asked); context.off('response', answer); };
    },
    async open(address) {
      try { await page.goto(address, { waitUntil: 'domcontentloaded', timeout: 60_000 }); return { came: true }; } catch (e) {
        return { came: false, why: firstLine(e) }; // an address that does not come is an answer of the world
      }
    },
    settled,
    async leaveWith(request) {
      // Asked for before the page is left, and taken after: nothing of the page is waited for.
      const headers = request.headers();
      headers.catch(() => { /* its caller hears it */ });
      await page.goto('about:blank').catch(() => { /* gone already, and so left */ });
      // The browser keeps the page it left, with what it still waits for, until the tab is gone.
      await this.close();
      return headers;
    },
    address: () => page.url(),
    title: () => page.title(),
    async text() {
      const parts: string[] = [];
      const missing: string[] = [];
      let others = false;
      for (const frame of page.frames()) {
        if (another(frame)) { others = true; continue; }
        try {
          if (await shown(frame)) parts.push(await frame.locator('body').innerText({ timeout: 10_000 }));
        } catch {
          missing.push(frame.url()); // a frame that went away or cannot be read is named as missing
        }
      }
      return { text: parts.filter((part) => part.trim()).join('\n\n'), missing, others };
    },
    html: () => page.content(),
    // How long it may take is the use case's to say.
    async picture() {
      // A frame of another site is not painted.
      const hidden = [];
      for (const frame of page.frames()) {
        if (!another(frame) || another(frame.parentFrame() as Frame)) continue;
        const element = await frame.frameElement();
        const was = await element.evaluate((one) => {
          const before = (one as HTMLElement).style.cssText;
          (one as HTMLElement).style.setProperty('visibility', 'hidden', 'important');
          return before;
        });
        hidden.push({ element, was });
      }
      try { return await page.screenshot({ fullPage: true, timeout: 0 }); } finally {
        for (const { element, was } of hidden) await element.evaluate((one, before) => { (one as HTMLElement).style.cssText = before; }, was).catch(() => { /* the frame is gone */ });
      }
    },
    async asksPassword() {
      for (const frame of page.frames()) {
        // A frame that went away asks for nothing.
        if (await frame.locator('input[type=password]:visible').count().catch(() => 0 /* gone */)) return true;
      }
      return false;
    },
    async links() {
      const out = [];
      for (const frame of page.frames()) {
        if (another(frame)) continue;
        const found = await frame.locator('a[href]').evaluateAll((all) => (all as HTMLAnchorElement[])
          .filter((a) => /^https?:$/.test(a.protocol))
          .map((a) => ({ text: a.innerText.trim(), address: a.href.split('#')[0] ?? '', download: a.hasAttribute('download') })))
          .catch(() => [] /* a frame that went away links to nothing */);
        out.push(...found);
      }
      return out;
    },
    async file(address) {
      // With the name the browser gives itself.
      const agent = await page.evaluate(() => navigator.userAgent);
      try {
        // With a fence the redirects are followed here, one by one, so that each address is asked about first.
        for (let at = address, hop = 0; hop <= 20; hop++) {
          if (fence && (!(await fence.allows(at)) || only?.opens(at) === false)) return { came: false, why: `${at} is not asked` };
          const response = await context.request.get(at, { headers: { 'user-agent': agent }, timeout: 60_000, ...(fence ? { maxRedirects: 0 } : {}) });
          const next = response.headers().location;
          if (fence && next && response.status() >= 300 && response.status() < 400) { at = new URL(next, at).href; continue; }
          return { came: true, status: response.status(), address: response.url(), challenge: response.headers()['cf-mitigated'] ?? null, retryAfter: response.headers()['retry-after'] ?? null, body: await response.body() };
        }
        return { came: false, why: 'too many redirects' };
      } catch (e) {
        return { came: false, why: firstLine(e) }; // a file that does not come is named as missing
      }
    },
    async click(text) {
      clicking = true;
      try { await page.getByText(text).first().click({ timeout: clickMs }); return true; } catch {
        return false; // nothing to click is an answer
      }
    },
    async scroll() {
      return page.evaluate(async () => {
        const from = scrollY;
        scrollBy(0, innerHeight);
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        return scrollY > from;
      });
    },
    async scrollToTop() {
      await page.evaluate(() => scrollTo(0, 0));
    },
    async ask({ address, body, as, mayCarry, mayGo, ...options }) {
      // Bytes go into the page as text, which it turns back into bytes.
      const bytes = body instanceof Uint8Array ? Buffer.from(body).toString('base64') : null;
      const init = { ...options, ...(typeof body === 'string' ? { body } : {}) };
      const answer = mayCarry || mayGo
        ? await looked(address, init, bytes, as === 'bytes', options.headers, mayCarry ?? (() => true), mayGo ?? (() => true))
        : await page.evaluate(`(${inPage})(${JSON.stringify(address)}, ${JSON.stringify(init)}, ${JSON.stringify(bytes)}, ${as === 'bytes'})`) as Awaited<ReturnType<typeof inPage>>;
      if (!answer.came) return answer;
      const { packed: got, ...rest } = answer;
      return got === null ? rest : { ...rest, bytes: new Uint8Array(Buffer.from(got, 'base64')) };
    },
    async direct({ address, method, headers, body, credentials, as, mayCarry }) {
      // With the name the browser gives itself.
      const agent = await page.evaluate(() => navigator.userAgent);
      const origin = originOf(address);
      const typed = body === undefined || Object.keys(headers).some((name) => name.toLowerCase() === 'content-type');
      const carries = mayCarry ?? ((to: string) => originOf(to) === origin);
      let [verb, data] = [method, body === undefined ? undefined : Buffer.from(body)];
      try {
        for (let at = address, hop = 0; hop <= 20; hop++) {
          if (fence && !(await fence.allows(at))) { fence.kept(at, false); return { came: false, why: `${at} is not asked` }; }
          if (only && !only.opens(at)) { only.kept(at); return { came: false, why: `${at} is not asked` }; }
          // An empty header keeps the cookies of the profile out.
          const own = { ...(typed || typeof body !== 'string' ? {} : { 'content-type': 'text/plain;charset=UTF-8' }), ...headers, ...(credentials === 'include' ? {} : { cookie: '' }) };
          const response = await context.request.fetch(at, {
            method: verb,
            headers: { ...(hop === 0 || carries(at) ? own : {}), 'user-agent': agent },
            ...(data === undefined ? {} : { data }), maxRedirects: 0, timeout: 60_000,
          });
          const next = response.headers().location;
          const to = next && response.status() >= 300 && response.status() < 400 ? new URL(next, at).href : null;
          if (to && /^https?:/i.test(to)) {
            if (response.status() < 307 && verb !== 'HEAD') [verb, data] = ['GET', undefined];
            if (data === undefined || carries(to)) {
              at = to;
              continue;
            }
          }
          const content = as === 'bytes' ? { text: '', bytes: new Uint8Array(await response.body()) } : { text: await response.text() };
          return { came: true, status: response.status(), address: to ?? response.url(), headers: response.headers(), ...content };
        }
        return { came: false, why: 'too many redirects' };
      } catch (e) {
        return { came: false, why: firstLine(e) }; // an address that does not come is an answer of the world
      }
    },
    async holdBack(allowed) {
      let armed = false;
      const held: Heard[] = [];
      const route = async (way: import('playwright-core').Route) => {
        const request = way.request();
        const one = heard(request);
        if (!armed || !one || allowed(request.method(), request.url())) return way.fallback();
        held.push(one);
        return way.abort('blockedbyclient');
      };
      await context.route('**/*', route);
      return {
        arm: () => { armed = true; },
        held: () => held,
        async stop() {
          await context.unroute('**/*', route).catch(() => { /* the browser is gone, and its routes with it */ });
        },
      };
    },
    async guard(allows, kept, held) {
      fence = { allows, kept };
      only = held;
      const { talk } = family;
      page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) clicking = false; });
      talk.on('Fetch.requestPaused', ({ requestId, request, resourceType, frameId }) => void (async () => {
        const here = !(await allows(request.url));
        const away = !here && resourceType === 'Document' && held?.opens(request.url) === false;
        const window = (here || away) && resourceType === 'Document' ? await ourWindow(talk, frameId) : null;
        // `only` holds windows, and a frame that a click leads; one that the page brings along goes as what it loads.
        const passes = (!here && !away) || window === false || (window === null && ((away && !(clicking && resourceType === 'Document')) || await theirs(talk, frameId)));
        if (passes) return talk.send('Fetch.continueRequest', { requestId });
        if (away) held!.kept(request.url);
        else kept(request.url, resourceType === 'Document');
        return talk.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
      })().catch(() => { /* the request or the browser is gone */ }));
      await talk.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
      await watched(page, fence);
    },
    scriptPage: () => page,
    gone: () => new Promise((gone) => {
      if (page.isClosed()) return gone();
      page.once('close', () => gone());
      context.browser()?.once('disconnected', () => gone());
    }),
    async close() {
      const mine = (await Promise.all(names)).filter((name) => name !== null);
      await closeOpened(context, mine).catch(() => { /* the browser is gone, and its windows with it */ });
      await Promise.all([...own].map((one) => one.close().catch(() => { /* gone already */ })));
      context.off('page', arrived);
      await family.talk.detach().catch(() => { /* the browser is gone */ });
    },
  };
}
