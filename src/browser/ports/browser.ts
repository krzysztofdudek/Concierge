import type { Owner } from '../domain/profile.ts';

export type Heard = {
  id: number;
  method: string;
  address: string;
  /** Pictures, style sheets, fonts and scripts are dull: they are no material. */
  dull: boolean;
  /** The tab, or a window it opened, goes to another address. */
  navigation: boolean;
  /** With `only`: it is asked by, or loads, a frame of another site, which a command names nothing of. */
  foreign: boolean;
  /** The address that was asked before any redirect. */
  first: string;
  /** The origin of the page that asked; null for a worker. */
  site: string | null;
  /** Names only, at once. `headers` also gives their values, which live only in memory. */
  headerNames(): string[];
  headers(): Promise<Record<string, string>>;
  body(): string | null;
};

export type Answered = Heard & { status: number; type: string; challenge: string | null; retryAfter: string | null; text(): Promise<string> };

export type Listener = { asked?(request: Heard): void; answered?(answer: Answered): void };

export type Link = { text: string; address: string; download: boolean };

export type Ask = { address: string; method: string; headers: Record<string, string>; body?: string | Uint8Array; credentials: 'include' | 'same-origin'; mode?: 'same-origin'; as?: 'bytes';
  /**
   * Whether the headers go to the address of a redirect too. `direct` without it sends them only to the origin asked
   * first; `ask` without it leaves a redirect to the page.
   */
  mayCarry?(address: string): boolean;
  /** No step of the question, the first or one of a redirect, goes where this says no. */
  mayGo?(address: string): boolean };

export type Answer = { status: number; address: string; headers: Record<string, string>; text: string; bytes?: Uint8Array };

/** The only addresses that the pages of a tab go to; `kept` hears of one that was kept back. */
export type Only = { opens(address: string): boolean; kept(address: string): void };

export type Came<T> = ({ came: true } & T) | { came: false; why: string };

export type Hold = { arm(): void; held(): Heard[]; stop(): Promise<void> };

/** A tab of a command, with the windows that it opens. */
export type Tab = {
  listen(listener: Listener): () => void;
  open(address: string): Promise<Came<object>>;
  /** Loaded, and nothing asked for a moment; some pages never stop, so there is a limit. */
  settled(): Promise<void>;
  /** Leaves the page and closes the tab at once, however far it has loaded; gives the headers of a request it sent. */
  leaveWith(request: Heard): Promise<Record<string, string>>;
  address(): string;
  title(): Promise<string>;
  /** `others` says that the text of a frame of another site was left out. */
  text(): Promise<{ text: string; missing: string[]; others: boolean }>;
  html(): Promise<string>;
  picture(): Promise<Uint8Array>;
  asksPassword(): Promise<boolean>;
  links(): Promise<Link[]>;
  file(address: string): Promise<Came<{ status: number; address: string; challenge: string | null; retryAfter: string | null; body: Uint8Array }>>;
  /** False when nothing that shows the text could be clicked. */
  click(text: string): Promise<boolean>;
  /** Scrolls one screen down; false at the end. */
  scroll(): Promise<boolean>;
  scrollToTop(): Promise<void>;
  /**
   * From inside the page. `unallowed` says that no answer came because the other site lets no page ask it. With
   * `mayCarry` a question whose steps cannot all be looked at is not taken further, and no answer comes.
   */
  ask(ask: Ask): Promise<Came<Answer> & { unallowed?: boolean }>;
  /**
   * The same question by the browser's own requests, with no page: the cookies of the profile go along only with
   * `include`. Each step of a redirect is looked at before it is taken: one that the headers may not go to gets none of
   * them, only the cookies the browser has for it, and a body is never sent there.
   */
  direct(ask: Ask): Promise<Came<Answer>>;
  /** Once armed, whatever is not `allowed` stays in the browser. */
  holdBack(allowed: (method: string, address: string) => boolean): Promise<Hold>;
  /**
   * From here on nothing of this tab, its frames, windows and workers goes to an address that `allows` refuses,
   * redirects and files included. `kept` hears of what was kept back; `page` says that a page or a frame was to go there.
   * With `only`, the tab and its windows themselves go nowhere else, nor do `file` and `direct`, nor does a frame that a
   * click leads away. A frame that the page brings along stays, and what it asks for is not held by it; `text`, `links`
   * and `picture` leave out what it shows, and `Heard.foreign` marks what it asks.
   */
  guard(allows: (address: string) => Promise<boolean>, kept: (address: string, page: boolean) => void, only?: Only): Promise<void>;
  /** The page as a script of the person gets it. */
  scriptPage(): unknown;
  /** Resolves once the tab is no more: closed, its window closed, or the browser gone. */
  gone(): Promise<void>;
  close(): Promise<void>;
};

/** A running browser, as far as one command holds on to it. */
export type Session = {
  window: boolean;
  /** One with an owner is written down, with the windows it opens. One without is the person's. */
  tab(owner?: Owner): Promise<Tab>;
  tabCount(): number;
  /** Closes what it brought back from its last session. */
  closeRestored(): Promise<void>;
  /** Closes the tabs whose owner is gone, and no other. */
  closeAbandoned(lives: (owner: Owner) => Promise<boolean>): Promise<void>;
  /** Until the person has closed the window, or the browser is gone. */
  closed(): Promise<void>;
  leave(): Promise<void>;
};

export type Browser = {
  running(profile: string): Promise<Session | null | { silent: number }>;
  /** Whether it runs and answers. Attaches to nothing and writes nothing. */
  look(profile: string): Promise<'runs' | 'none' | { silent: number }>;
  /** Whether Chromium is here already. */
  fetched(): Promise<boolean>;
  /** Ends one that is written down but has no address, fetches Chromium when there is none, and starts one. */
  start(profile: string, window: boolean, note: (line: string) => void, language?: string): Promise<boolean>;
  /** The addresses a name leads to as this computer looks it up, none when it cannot, and this computer's own. */
  resolve(host: string): Promise<{ at: string[]; own: string[] }>;
  /** What the last start lacked, a library or a sandbox, with what mends it; null once a start succeeded. */
  failure(): Promise<string | null>;
  /** False when none was written down. */
  end(profile: string): Promise<boolean>;
};
