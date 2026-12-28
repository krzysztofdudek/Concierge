// The browser is its own process, outliving the command that started it; commands attach to it and only ever
// disconnect. What is needed to attach again is in `concierge.json` in its profile.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type { Browser as Chromium, BrowserContext, Frame, Page, Request, Response } from 'playwright-core';
import type { Clock } from '../../../shared/ports/clock.ts';
import { namesFolder, type BrowserState, type Owner } from '../../domain/profile.ts';
import type { Answered, Browser, Heard, Session, Tab } from '../../ports/browser.ts';

const alive = (pid: number): boolean => {
  try { process.kill(pid, 0); return true; } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM'; // not ours to signal, yet there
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

const originOf = (address: string): string | null => (URL.canParse(address) ? new URL(address).origin : null);
const firstLine = (e: unknown): string => String((e as Error).message).split('\n')[0] ?? '';
const DULL = new Set(['image', 'stylesheet', 'font', 'script', 'media', 'manifest']);

export type ChromiumOptions = {
  home: string;
  /** Where Concierge's own Chromium lies. */
  browsers: string;
  clock: Clock;
  /** How long nothing must be asked for before a page counts as loaded. */
  quietMs?: number;
  /** How long a click waits for something that shows its words. */
  clickMs?: number;
  /** Stands for Chromium where only its process matters. */
  executable?: string;
};

export function chromiumBrowser({ home, browsers, clock, quietMs = 500, clickMs = 20_000, executable }: ChromiumOptions): Browser {
  const folderOf = (profile: string) => join(home, 'data', 'local', 'profiles', profile);
  const stateOf = (profile: string) => join(folderOf(profile), 'concierge.json');
  const tabsOf = (profile: string) => join(folderOf(profile), 'tabs');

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
    if (browser) {
      try { await (await browser.newBrowserCDPSession()).send('Browser.close'); } catch { /* it went while answering */ }
    } else if (isOurs(state.pid, folder)) process.kill(state.pid, 'SIGTERM');
    await clock.wait(() => !alive(state.pid), clock.now() + 10_000);
    if (isOurs(state.pid, folder)) process.kill(state.pid, 'SIGKILL');
    rmSync(stateOf(profile), { force: true });
    return true;
  }

  async function attach(state: BrowserState & { ws: string }) {
    const chromium = await playwright();
    try { return await chromium.connectOverCDP(state.ws, { timeout: 10_000 }); } catch {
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

    async start(profile, window, note) {
      const folder = folderOf(profile);
      // One whose start was cut is still written down, with no address to attach to.
      await end(profile);
      const exe = await chromiumPath(note);
      const portFile = join(folder, 'DevToolsActivePort');
      rmSync(portFile, { force: true });
      rmSync(tabsOf(profile), { recursive: true, force: true });
      const args = [
        `--user-data-dir=${folder}`,
        '--remote-debugging-port=0',
        '--no-first-run',
        '--no-default-browser-check',
        '--window-size=1440,900',
        // Without it Chromium drops session cookies when it ends.
        '--restore-last-session',
        // A Mac otherwise unloads the profile with its last window: the session cookies of a sign-in go, and nothing can attach.
        '--disable-features=DestroyProfileOnBrowserClose',
        process.platform === 'darwin' ? '--use-mock-keychain' : '--password-store=basic',
        ...(window ? ['about:blank'] : ['--headless', '--no-startup-window']),
      ];
      const child = spawn(exe, args, { detached: true, stdio: 'ignore' });
      const write = (ws: string | null) => writeJson(stateOf(profile), { pid: child.pid ?? 0, window, ws } satisfies BrowserState);
      if (child.pid) write(null);
      let ended = false;
      child.on('exit', () => { ended = true; });
      child.on('error', () => { ended = true; });
      child.unref();
      let address = '';
      await clock.wait(() => {
        address = addressIn(folder) ?? '';
        return address !== '' || ended;
      }, clock.now() + 30_000);
      if (address) { write(address); return true; }
      if (!ended) child.kill('SIGKILL');
      rmSync(stateOf(profile), { force: true });
      return false;
    },

    async end(profile) {
      const state = readState(profile);
      const browser = state?.ws ? await attach({ ...state, ws: state.ws }) : null;
      return end(profile, browser ?? undefined);
    },
  };
}

type Waits = { quietMs: number; clickMs: number };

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
      if (!owner) return tabOf(context, page, clock, waits);
      await writeDown(tabs, context, page, owner);
      // A window that the tab opens is its command's too.
      return tabOf(context, page, clock, waits, (popup) => void writeDown(tabs, context, popup, owner).catch(() => { /* it closed at once */ }));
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

function tabOf(context: BrowserContext, page: Page, clock: Clock, { quietMs, clickMs }: Waits, opened: (popup: Page) => void = () => {}): Tab {
  const own = new Set<Page>();
  const open = new Set<Request>();
  let changed = clock.now();
  const follow = (one: Page) => {
    own.add(one);
    one.on('popup', (popup) => { follow(popup); opened(popup); });
    const over = (request: Request) => { open.delete(request); changed = clock.now(); };
    one.on('request', (request) => { open.add(request); changed = clock.now(); });
    one.on('requestfinished', over);
    one.on('requestfailed', over);
  };
  follow(page);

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
      text: () => response.text(),
    };
  };

  async function shown(frame: Frame) {
    for (let inner = frame; inner.parentFrame(); inner = inner.parentFrame() as Frame) {
      if (!(await (await inner.frameElement()).isVisible())) return false;
    }
    return true;
  }

  async function settled() {
    // A page that never loads is read as far as it came.
    await page.waitForLoadState('load', { timeout: 15_000 }).catch(() => { /* never loads */ });
    const limit = clock.now() + 8000;
    changed = clock.now();
    await clock.wait(() => !open.size && clock.now() - changed >= quietMs, limit);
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
    address: () => page.url(),
    title: () => page.title(),
    async text() {
      const parts: string[] = [];
      const missing: string[] = [];
      for (const frame of page.frames()) {
        try {
          if (await shown(frame)) parts.push(await frame.locator('body').innerText({ timeout: 10_000 }));
        } catch {
          missing.push(frame.url()); // a frame that went away or cannot be read is named as missing
        }
      }
      return { text: parts.filter((part) => part.trim()).join('\n\n'), missing };
    },
    html: () => page.content(),
    picture: () => page.screenshot({ fullPage: true }),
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
        const response = await context.request.get(address, { headers: { 'user-agent': agent }, timeout: 60_000 });
        return { came: true, status: response.status(), address: response.url(), challenge: response.headers()['cf-mitigated'] ?? null, body: await response.body() };
      } catch (e) {
        return { came: false, why: firstLine(e) }; // a file that does not come is named as missing
      }
    },
    async click(text) {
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
    async ask({ address, ...options }) {
      const answer = await page.evaluate(async ([to, init]) => {
        try {
          const response = await fetch(to, init);
          return { came: true as const, status: response.status, address: response.url, headers: Object.fromEntries(response.headers), text: await response.text() };
        } catch (e) {
          return { came: false as const, why: (e as Error).message }; // the browser would not send it
        }
      }, [address, options] as const);
      return answer;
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
    scriptPage: () => page,
    async close() {
      await Promise.all([...own].map((one) => one.close().catch(() => { /* gone already */ })));
    },
  };
}
