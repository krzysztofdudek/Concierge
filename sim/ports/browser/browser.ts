// The simulated browser knows pages, tabs, cookies of the session, requests and clicks, and no more.
import type { Answered, Ask, Browser, Heard, Listener, Only, Session, Tab } from '../../../src/browser/ports/browser.ts';
import type { Computer, Question, SimBrowser, SimTab } from '../computer.ts';
import { answer, render, type Element, type Page, type Response, type Sends } from './site.ts';

type Ran = { address: string; page: Page | null; member: boolean; scrolled: boolean; led?: Map<string, string> };

export function simulatedBrowser(computer: Computer, pid: number): Browser {
  const profileOf = (name: string) => computer.profiles.get(name) ?? computer.profiles.set(name, { cookies: new Map(), state: null }).get(name)!;
  const live = (name: string) => computer.browsers.find((one) => one.alive && one.profile === name);
  const must = (name: string) => {
    if (!computer.holds(pid, name)) computer.wrongs.push(`process ${pid} drove the browser of ${name} without its turn`);
  };

  async function end(name: string) {
    await computer.gate(pid, 'end');
    const profile = computer.profiles.get(name);
    if (!profile?.state) return false;
    must(name);
    for (const one of computer.browsers) if (one.profile === name) one.alive = false;
    profile.state = null;
    computer.writes.push({ pid, what: 'end', profile: name });
    computer.touch();
    return true;
  }

  return {
    async running(name) {
      await computer.gate(pid);
      const profile = computer.profiles.get(name);
      if (!profile?.state?.ws) return null;
      const browser = live(name);
      if (browser?.silent) return { silent: browser.pid };
      if (browser) return session(computer, pid, browser);
      profile.state = null;
      return null;
    },
    async look(name) {
      await computer.gate(pid);
      const browser = computer.profiles.get(name)?.state?.ws ? live(name) : undefined;
      if (!browser) return 'none';
      return browser.silent ? { silent: browser.pid } : 'runs';
    },
    async fetched() {
      await computer.gate(pid);
      return computer.fetched;
    },
    async start(name, window, note, language) {
      await end(name);
      must(name);
      // Chromium makes the folder it is given, so this would bring back a profile that was forgotten.
      if (computer.holds(pid, name) && !computer.profiles.has(name)) computer.wrongs.push(`process ${pid} started a browser for ${name}, which is no profile`);
      computer.writes.push({ pid, what: 'start', profile: name });
      if (!computer.fetched) { note('fetching Chromium into /made-up/browsers (once)'); computer.fetched = true; }
      await computer.gate(pid, 'spawn');
      computer.startFailure = computer.cannotStart;
      if (computer.cannotStart !== null) { note(computer.cannotStart); return false; }
      // One with a window opens with an empty tab of its own.
      const tabs = window ? [{ owner: 0, address: 'about:blank', signIn: false }] : [];
      const browser: SimBrowser = { pid: computer.nextPid(), profile: name, window, alive: true, tabs, ...(language ? { language } : {}) };
      computer.browsers.push(browser);
      profileOf(name).state = { pid: browser.pid, window, ws: null };
      await computer.gate(pid, 'start');
      profileOf(name).state = { pid: browser.pid, window, ws: `ws://127.0.0.1:1/${browser.pid}` };
      return true;
    },
    async failure() {
      await computer.gate(pid);
      return computer.startFailure;
    },
    async resolve(host) {
      await computer.gate(pid);
      const bare = host.replace(/^\[|\]$/g, '');
      const literal = /^[\d.]+$/.test(bare) || bare.includes(':') ? [bare] : [];
      // Every made-up name of a site leads somewhere public, unless the world says otherwise.
      if (bare === 'localhost') return { at: ['127.0.0.1', '::1'], own: computer.own };
      return { at: computer.names.get(bare) ?? (literal.length ? literal : /(^|\.)example$/.test(bare) ? ['203.0.113.5'] : []), own: computer.own };
    },
    end,
  };
}

function session(computer: Computer, pid: number, browser: SimBrowser): Session {
  const restored = [...browser.tabs];
  const gone = () => !browser.alive || !browser.tabs.length;
  return {
    window: browser.window,
    async tab(owner) {
      await computer.gate(pid, 'tab');
      if (!computer.holds(pid, browser.profile)) computer.wrongs.push(`process ${pid} opened a tab of ${browser.profile} without its turn`);
      if (!browser.alive) throw new Error('the browser is gone');
      const tab: SimTab = { owner: pid, address: 'about:blank', signIn: false, ...(owner ? { of: owner.pid } : {}) };
      browser.tabs.push(tab);
      computer.opened.push({ pid, profile: browser.profile });
      return tabOf(computer, pid, browser, tab);
    },
    tabCount: () => browser.tabs.length,
    async closeRestored() {
      await computer.gate(pid);
      computer.closeTabs(browser, (tab) => restored.includes(tab));
    },
    async closeAbandoned(lives) {
      await computer.gate(pid);
      const gone = new Set<SimTab>();
      for (const tab of browser.tabs) if (tab.of !== undefined && !(await lives({ pid: tab.of }))) gone.add(tab);
      if (gone.size) computer.closeTabs(browser, (tab) => gone.has(tab));
    },
    async closed() {
      for (const tab of browser.tabs) if (tab.owner === pid) tab.signIn = true;
      while (!gone()) {
        await computer.changed();
        await computer.gate(pid);
      }
    },
    async leave() {
      await computer.gate(pid);
    },
  };
}

function tabOf(computer: Computer, pid: number, browser: SimBrowser, tab: SimTab): Tab {
  const listeners = new Set<Listener>();
  let now: Ran = { address: 'about:blank', page: null, member: false, scrolled: false };
  let ids = 0;
  let armed = false;
  let allows: (method: string, address: string) => boolean = () => true;
  const held: Heard[] = [];
  let fence: { allows(address: string): Promise<boolean>; kept(address: string, page: boolean): void } | null = null;
  let only: Only | undefined;

  const there = async (operation?: string) => {
    await computer.gate(pid, operation);
    if (!browser.alive || !browser.tabs.includes(tab)) throw new Error('the browser or its tab is gone');
  };
  const originOf = (address: string) => (URL.canParse(address) ? new URL(address).origin : '');
  const cookies = () => computer.profiles.get(browser.profile)!.cookies;
  const cookieOf = (address: string) => cookies().get(originOf(address));

  function heard(address: string, sends: Sends, sent: { navigation?: boolean; first?: string; site?: string | null; dull?: boolean; body?: string; foreign?: boolean }): Heard {
    const headers: Record<string, string> = { accept: '*/*', 'user-agent': 'Simulated', ...(cookieOf(address) ? { cookie: cookieOf(address)! } : {}), ...sends.headers };
    return {
      id: ++ids,
      method: sends.method,
      address,
      dull: sent.dull ?? false,
      navigation: sent.navigation ?? false,
      foreign: sent.foreign ?? false,
      first: sent.first ?? address,
      site: sent.site === undefined ? originOf(now.address) : sent.site,
      headerNames: () => Object.keys(headers).filter((name) => name !== 'cookie'),
      headers: async () => headers,
      body: () => sent.body ?? null,
    };
  }

  /** One request and, unless it is held back, its answer. */
  async function send(address: string, sends: Sends, sent: Parameters<typeof heard>[2] & { quiet?: boolean; direct?: boolean } = {}): Promise<{ request: Heard; response: Response | null; kept?: boolean }> {
    const body = sent.body ?? (sends.body === undefined ? undefined : JSON.stringify(sends.body));
    const request = heard(address, sends, { ...sent, ...(body === undefined ? {} : { body }) });
    // A file is fetched beside the page, so its listeners hear nothing of it.
    const hearing = sent.quiet ? [] : listeners;
    for (const one of hearing) one.asked?.(request);
    if (fence && !(await fence.allows(address))) {
      // A file that is not asked is only missing, and whoever fetches it hears that.
      if (!sent.quiet) fence.kept(address, sent.navigation ?? false);
      return { request, response: null, kept: true };
    }
    if (armed && !allows(sends.method, address)) { held.push(request); return { request, response: null }; }
    await there('answer');
    const url = new URL(address);
    const headers = await request.headers();
    // Another site answers anything; of the routes it keeps only those that lead on.
    const elsewhere = (path: string): Response => {
      const route = computer.site.routes[path];
      const location = route && 'redirect' in route ? route.redirect : undefined;
      return { status: location ? 302 : 200, type: 'application/json', body: '{}', headers: { 'content-type': 'application/json', ...(location ? { location } : {}) }, member: false };
    };
    computer.reached.push({ method: sends.method, address, headers, command: pid, ...(sent.navigation ? { navigation: true } : {}), ...(sent.direct ? { direct: true } : {}), ...(body === undefined ? {} : { body }) });
    const response: Response = url.origin === computer.origin || url.origin === computer.sibling
      ? answer(computer.site, { method: sends.method, path: url.pathname + url.search, headers, ...(body === undefined ? {} : { body }) }, computer)
      : elsewhere(url.pathname);
    const cookie = response.headers['set-cookie']?.split(';')[0];
    if (cookie) cookies().set(url.origin, cookie);
    const answered: Answered = { ...request, status: response.status, type: response.type, challenge: response.headers['cf-mitigated'] ?? null, retryAfter: response.headers['retry-after'] ?? null, text: async () => response.body };
    for (const one of hearing) one.answered?.(answered);
    return { request, response };
  }

  /** The page that the made-up site, or its sibling, shows at an address. */
  const pageAt = (address: string): Page | null => {
    const { origin, pathname } = new URL(address);
    const route = origin === computer.origin || origin === computer.sibling ? computer.site.routes[pathname] : undefined;
    return route && 'page' in route ? route.page : null;
  };
  const isForeign = (address: string) => !!only && /^https?:/i.test(address) && !only.opens(address);
  const frames = (page: Page, base: string): { address: string; page: Page }[] => page.elements.flatMap((element) => {
    if (!('frame' in element) || !element.shown) return [];
    const address = (element.name && now.led?.get(element.name)) || new URL(element.frame, base).href;
    const inner = pageAt(address);
    return inner ? [{ address, page: inner }] : [];
  });
  const allPages = () => (now.page ? [{ address: now.address, page: now.page }, ...frames(now.page, now.address)] : []);
  const shownPages = () => allPages().filter(({ address }, at) => !at || !isForeign(address));

  async function load(address: string, sends: Sends) {
    const full = new URL(sends.path, address).href;
    await send(full, sends);
  }

  /** A navigation, followed through its redirects, and then what the page asks for by itself. */
  /** A new navigation ends what the one before it still had to send. */
  let navigations = 0;

  async function go(address: string, sends: Sends = { method: 'GET', path: address }): Promise<{ came: true } | { came: false; why: string }> {
    // As a real browser does for a page's own data: and blob:, and for a script that goes to a file.
    if (/^file:/.test(address) && fence) { fence.kept(address, true); return { came: false, why: 'net::ERR_BLOCKED_BY_CLIENT' }; }
    const mine = ++navigations;
    if (/^(data|blob|file|about):/.test(address)) { now = { address, page: null, member: false, scrolled: false }; tab.address = address; return { came: true }; }
    if (![computer.origin, computer.elsewhere, computer.sibling].includes(originOf(address)) && !computer.names.has(new URL(address).hostname) && !/^(localhost|[\d.]+|\[[\da-f:]+\])$/.test(new URL(address).hostname)) return { came: false, why: 'net::ERR_NAME_NOT_RESOLVED' };
    let at = address;
    let how = sends;
    for (let hop = 0; hop < 5; hop++) {
      if (only && !only.opens(at)) { only.kept(at); return { came: false, why: 'net::ERR_BLOCKED_BY_CLIENT' }; }
      const { response, kept } = await send(at, how, { navigation: true, first: address, site: originOf(now.address) });
      if (kept) return { came: false, why: 'net::ERR_BLOCKED_BY_CLIENT' };
      if (!response) return { came: true };
      const next = response.headers.location;
      if (next) { at = new URL(next, at).href; how = { method: 'GET', path: at }; continue; }
      now = { address: at, page: response.page ?? null, member: response.member, scrolled: false };
      tab.address = at;
      for (const frame of response.page ? frames(response.page, at) : []) await send(frame.address, { method: 'GET', path: frame.address }, { foreign: isForeign(frame.address) });
      const still = () => mine === navigations;
      for (const one of response.page?.loads ?? []) if (still()) await load(at, one);
      for (const one of response.page?.worker ?? []) if (still()) await send(new URL(one.path, at).href, one, { site: null });
      if (response.page?.late && still()) {
        await there('load');
        for (const one of response.page.late) if (still()) await load(at, one);
      }
      // As a script of the page that sends it on.
      if (response.page?.goes && still()) await go(new URL(response.page.goes, at).href);
      return { came: true };
    }
    return { came: false, why: 'net::ERR_TOO_MANY_REDIRECTS' };
  }

  const words = (element: Element, member: boolean): string => {
    if ('text' in element) return element.text;
    if ('link' in element) return element.link;
    if ('button' in element) return element.button;
    if ('greets' in element) return member ? element.greets.member : element.greets.stranger;
    return '';
  };
  // A made-up version: what counts is that nothing says it runs without a window or is driven.
  const seen = () => `automated: false; language: ${browser.language ?? 'en-GB'}; agent: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/1.0.0.0 Safari/537.36`;
  const textOf = () => shownPages().map(({ page }) => page.elements.map((element) => ('seen' in element ? seen() : words(element, now.member))).filter(Boolean).join('\n')).join('\n\n');

  async function click(text: string) {
    await there('click');
    const found = now.page?.elements.find((element) => ('link' in element || 'button' in element) && words(element, now.member).toLowerCase().includes(text.toLowerCase()));
    if (!found) return false;
    if ('link' in found && found.into) {
      const to = new URL(found.to, now.address).href;
      // A frame that a click leads away is held as the page itself is.
      if (isForeign(to)) only!.kept(to);
      else {
        await send(to, { method: 'GET', path: to });
        (now.led ??= new Map()).set(found.into, to);
      }
    } else if ('link' in found) await go(new URL(found.to, now.address).href);
    else if ('button' in found) await send(new URL(found.sends.path, now.address).href, found.sends);
    return true;
  }

  /** Writes a question of the command down, and gives back what writes down its answer. */
  function question(address: string) {
    const one: Question = { command: pid, site: originOf(address), at: computer.now };
    computer.questions.push(one);
    return (status: number, retryAfter: string | null) => {
      one.answered = computer.now;
      if ((status === 429 || status === 503) && retryAfter) one.notBefore = /^\d+$/.test(retryAfter) ? computer.now + Number(retryAfter) * 1000 : Date.parse(retryAfter);
    };
  }

  // The made-up site reads text, and so do the checks of a world.
  const read = (body: string | Uint8Array | undefined) => (body instanceof Uint8Array ? new TextDecoder().decode(body) : body);

  const content = ({ raw, body }: Response, as?: 'bytes') => (as === 'bytes'
    ? { text: '', bytes: raw ?? new TextEncoder().encode(body) }
    : { text: raw ? new TextDecoder().decode(raw) : body });

  async function ask({ address, method, headers, body, credentials, mode, as, mayCarry, mayGo }: Ask) {
    await there('ask');
    const answeredWith = question(address);
    let [at, verb, data] = [address, method, read(body)];
    // A name that is reserved to lead nowhere.
    if (new URL(at).hostname.endsWith('.invalid')) return { came: false as const, why: 'net::ERR_NAME_NOT_RESOLVED' };
    if (originOf(at) !== originOf(now.address) && computer.closedToPages.has(new URL(at).pathname)) return { came: false as const, why: 'the site does not let a page ask it', unallowed: true };
    for (let hop = 0; hop < 5; hop++) {
      const away = hop > 0 && !!mayCarry && !mayCarry(at);
      if (away && data !== undefined) return { came: false as const, why: 'kept back' };
      const cross = originOf(at) !== originOf(now.address);
      if (cross && mode === 'same-origin') return { came: false as const, why: 'the request may not leave the site' };
      const given = away ? {} : headers;
      const sent = credentials === 'include' || !cross ? given : { ...given, cookie: '' };
      if (mayGo && !mayGo(at)) return { came: false as const, why: 'not asked' };
      const { response } = await send(at, { method: verb, path: at, headers: sent }, data === undefined ? {} : { body: data });
      if (!response) return { came: false as const, why: 'held back' };
      const next = response.headers.location;
      if (!next) {
        answeredWith(response.status, response.headers['retry-after'] ?? null);
        return { came: true as const, status: response.status, address: at, headers: response.headers, ...content(response, as) };
      }
      at = new URL(next, at).href;
      if (response.status < 307 && verb !== 'HEAD') [verb, data] = ['GET', undefined];
    }
    return { came: false as const, why: 'too many redirects' };
  }

  async function direct({ address, method, headers, body, credentials, as, mayCarry }: Ask) {
    await there('ask');
    const answeredWith = question(address);
    const carries = mayCarry ?? ((to: string) => originOf(to) === originOf(address));
    let [at, verb, data] = [address, method, read(body)];
    for (let hop = 0; hop < 5; hop++) {
      const sent = hop > 0 && !carries(at) ? {} : credentials === 'include' ? headers : { ...headers, cookie: '' };
      if (only && !only.opens(at)) { only.kept(at); return { came: false as const, why: 'kept back' }; }
      const { response, kept } = await send(at, { method: verb, path: at, headers: sent }, { ...(data === undefined ? {} : { body: data }), quiet: true, direct: true });
      if (kept) { fence!.kept(at, false); return { came: false as const, why: 'kept back' }; }
      if (!response) return { came: false as const, why: 'held back' };
      const next = response.headers.location;
      const to = next ? new URL(next, at).href : null;
      if (to && /^https?:/i.test(to)) {
        if (response.status < 307 && verb !== 'HEAD') [verb, data] = ['GET', undefined];
        if (data === undefined || carries(to)) { at = to; continue; }
      }
      answeredWith(response.status, response.headers['retry-after'] ?? null);
      return { came: true as const, status: response.status, address: to ?? at, headers: response.headers, ...content(response, as) };
    }
    return { came: false as const, why: 'too many redirects' };
  }

  /** The page of a script: only what is listed here, and anything else is refused by its name. */
  function scriptPage() {
    const only = <T extends object>(what: T): T => new Proxy(what, {
      get(target, name) {
        if (name in target || typeof name === 'symbol' || name === 'then') return Reflect.get(target, name);
        throw new Error(`the simulated page does not know "${name}"`);
      },
    });
    return only({
      goto: async (address: string) => { const went = await go(address); if (!went.came) throw new Error(went.why); },
      url: () => now.address,
      title: async () => now.page?.title ?? '',
      getByText: (text: string) => only({ click: async () => { if (!(await click(text))) throw new Error(`nothing shows "${text}"`); } }),
      locator: (_selector: string) => only({ innerText: async () => textOf() }),
      waitForLoadState: async () => { await there(); },
    });
  }

  return {
    listen(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    async open(address) {
      await there('open');
      return go(address);
    },
    async settled() { await there('settle'); },
    async leaveWith(request) {
      const headers = await request.headers();
      await there('leave');
      await go('about:blank');
      await this.close();
      return headers;
    },
    address: () => now.address,
    async title() { await there(); return now.page?.title ?? ''; },
    async text() { await there(); return { text: textOf(), missing: [], others: allPages().length > shownPages().length }; },
    async html() { await there(); return now.page ? render(now.page, now.member) : ''; },
    async picture() { await there('picture'); return new TextEncoder().encode(`a picture of ${now.address}`); },
    async asksPassword() { await there(); return shownPages().some(({ page }) => page.elements.some((element) => 'password' in element)); },
    async links() {
      await there();
      return shownPages().flatMap(({ address, page }) => page.elements.flatMap((element) => ('link' in element
        ? [{ text: element.link, address: new URL(element.to, address).href, download: element.download ?? false }]
        : [])));
    },
    async file(address) {
      await there('file');
      const answeredWith = question(address);
      let at = address;
      for (let hop = 0; hop < 5; hop++) {
        if (only && !only.opens(at)) return { came: false, why: `${at} is not asked` };
        const { response } = await send(at, { method: 'GET', path: at }, { quiet: true });
        const next = response?.headers.location;
        if (!response) break;
        if (!next) {
          const retryAfter = response.headers['retry-after'] ?? null;
          answeredWith(response.status, retryAfter);
          return { came: true, status: response.status, address: at, challenge: null, retryAfter, body: new TextEncoder().encode(response.body) };
        }
        at = new URL(next, at).href;
      }
      return { came: false, why: 'it did not come' };
    },
    click,
    async scroll() {
      await there('scroll');
      if (now.scrolled || !now.page?.onScroll) return false;
      now.scrolled = true;
      for (const one of now.page.onScroll) await load(now.address, one);
      return true;
    },
    async scrollToTop() { await there(); },
    ask,
    direct,
    async holdBack(allowed) {
      await there();
      allows = allowed;
      return { arm: () => { armed = true; }, held: () => held, stop: async () => { armed = false; } };
    },
    async guard(allows, kept, held) {
      await there();
      fence = { allows, kept };
      only = held;
    },
    scriptPage,
    async gone() {
      while (browser.alive && browser.tabs.includes(tab)) {
        await computer.changed();
        await computer.gate(pid);
      }
    },
    async close() {
      await computer.gate(pid);
      if (browser.tabs.includes(tab)) computer.closeTabs(browser, (one) => one === tab);
    },
  };
}
