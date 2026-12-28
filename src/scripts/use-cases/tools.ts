// What a script gets, in a tab, in its profile's turn: the same for `run` and for both halves of `write`.
import type { Fence } from '../../browser/use-cases/fence.ts';
import { call, type CallOptions, type Keeping, type Kept as KeptHeaders } from '../../browser/use-cases/call.ts';
import type { Beside, Command } from '../../browser/use-cases/command.ts';
import type { Pace } from '../../browser/use-cases/pace.ts';
import { hearAndLeave } from '../../browser/use-cases/leave.ts';
import type { Turn } from '../../browser/use-cases/turn.ts';
import { watch, type Watch } from '../../browser/use-cases/watch.ts';
import type { Heard, Tab } from '../../browser/ports/browser.ts';
import { isWebAddress, leadsAway } from '../../shared/domain/address.ts';
import { isPlainName } from '../../shared/domain/names.ts';
import { firstLine, refuse, told, type Refusal } from '../../shared/domain/refusal.ts';
import { asItIs, safe, safeText, safeUrl, sitesOnly, type Safe } from '../../shared/domain/secrets.ts';
import { stop } from '../../shared/domain/stop.ts';
import type { ResultFolder } from '../../shared/ports/results.ts';
import type { Memory } from '../ports/memory.ts';

type Sent = { sent: number; sites: Record<string, number> };
/** What a run of a script leaves for its `result.json`. */
export type Kept = { requests: Sent; sites: Set<string>; got: unknown[]; missing: unknown[]; log: Safe[]; writes: Promise<unknown>[]; unsaved: Refusal[]; forbidden: { inARow: number } };

export const nothingKept = (): Kept => ({ requests: { sent: 0, sites: {} }, sites: new Set(), got: [], missing: [], log: [], writes: [], unsaved: [], forbidden: { inARow: 0 } });

/** `got` of `result.json`: a quiet profile counts its requests and names none. */
export const gotBy = (kept: Kept, quiet: boolean | undefined) => (quiet ? kept.got.filter((one) => !(one as { call?: unknown }).call) : kept.got);
/** What the person asked a script with: a quiet profile keeps the values. */
export const argsBy = (args: Record<string, unknown>, quiet: boolean | undefined) => (quiet ? Object.keys(args) : args);

/** What a quiet profile says of a script that threw: the last answer it got, or else where it was. */
function threw({ got, sites }: Kept): Safe {
  const last = (got as { call?: string; status?: number }[]).findLast((one) => one.call !== undefined);
  if (last) return safe`the script threw, after ${last.status} of ${sitesOnly(last.call!)}`;
  return sites.size ? safe`the script threw at ${[...sites].join(', ')}` : safe`the script threw`;
}

export function plainText(value: unknown): string | null {
  try { return JSON.stringify(value) ?? null; } catch {
    return null; // told as a refusal of the run
  }
}

/** What the script of this profile kept the last time. */
export async function keptOf(store: Memory, profile: string, script: string) {
  const text = await store.read(profile, script, 'memory');
  const headers = await store.read(profile, script, 'headers');
  const all = (headers === null ? {} : JSON.parse(headers)) as Record<string, KeptHeaders>;
  const memory = (text === null ? {} : JSON.parse(text)) as Record<string, unknown>;
  return {
    memory,
    keeping: {
      get: async (key: string) => all[key] ?? null,
      async set(key: string, kept: KeptHeaders | null) {
        if (kept) all[key] = kept;
        else delete all[key];
        await store.write(profile, script, 'headers', JSON.stringify(all));
      },
      /** After a refusal, of every script of the profile: the next run opens its page again. */
      async drop() {
        for (const key of Object.keys(all)) delete all[key];
        await store.forgetHeaders(profile);
      },
    },
    /** Only after a script that ended well, so that after a failure the same things come again. */
    async remember(): Promise<Refusal | null> {
      const after = plainText(memory);
      if (after === null) return told('failed', safe`what the script put into memory is not plain data`);
      if (after !== (text ?? '{}')) await store.write(profile, script, 'memory', after);
      return null;
    },
  };
}

export type Drive = {
  command: Command;
  tab: Tab; turn: Turn; beside: Beside; pace: Pace; most: number;
  folder: ResultFolder; kept: Kept;
  keeping: Pick<Keeping, 'get' | 'set'> & { drop(): Promise<void> };
  /** The script does what the person said yes to: what it sends need not only read. */
  changes?: boolean;
};

/** Runs one function of a script in the tab. A refusal comes back; what it returned, when there is none. */
export async function drive({ command, tab, turn, beside, pace, most, folder, kept, keeping, changes }: Drive, script: (tools: Record<string, unknown>) => unknown): Promise<{ refusal: Refusal | null; returned?: unknown }> {
  const sent: Heard[] = [];
  const lacks = (missing: readonly Safe[]) => kept.missing.push(...(command.quiet ? missing.map(sitesOnly) : missing));
  const listened = tab.listen({
    asked(request) {
      sent.push(request);
      if (request.navigation && isWebAddress(request.address)) kept.sites.add(new URL(request.address).origin);
    },
  });
  const seen = watch(tab);
  /** What the page that is only heard sends and lacks counts like the script's own. */
  const hear = (page: string, like: string, fits: (address: string) => boolean) => beside(async (aside) => {
    const listened = aside.listen({
      asked(request) {
        if (request.navigation && isWebAddress(request.address)) kept.sites.add(new URL(request.address).origin);
      },
    });
    const watched = watch(aside);
    try {
      return await hearAndLeave(command.clock, aside, watched, page, like, fits);
    } finally {
      listened();
      lacks(watched.missing);
      watched.stop();
    }
  });
  const tools = toolsOf({ quiet: command.quiet, tab, turn, seen, sent, folder, kept, say: command.say, pace, most, fence: command.fence, changes, keeping: { ...keeping, opened: new Set(), hear } });
  const over = async (refusal: Refusal | null) => {
    if (refusal?.refused === 'refused' || refusal?.refused === 'signed-out') await keeping.drop();
    return refusal;
  };
  try {
    // A script may wait for something of its own, which nothing would ever end once its tab is gone.
    // A command that is being stopped closes the tab itself, and ends by its own way.
    const lost = tab.gone().then(() => (command.stopping ? new Promise<never>(() => {}) : tools.lose()));
    const returned = await Promise.race([script({ page: tab.scriptPage(), ...tools.tools }), lost]);
    const refusal = tools.stopped() ?? leadsAway(tab.address());
    return { refusal: await over(refusal), returned };
  } catch (e) {
    // Whatever a script of the person throws is a script that threw; `stop` carries its own refusal.
    return { refusal: await over(tools.stopped() ?? { ...refuse('failed', safe`${firstLine(e)}`), hushed: threw(kept) }) };
  } finally {
    listened();
    lacks(seen.missing);
    seen.stop();
  }
}

type Given = { tab: Tab; turn: Turn; seen: Watch; sent: Heard[]; folder: ResultFolder; kept: Kept; say(line: Safe): void; pace: Pace; most: number; fence: Fence | undefined; keeping: Keeping; changes: boolean | undefined; quiet: boolean | undefined };

function toolsOf({ tab, turn, seen, sent, folder, kept, say, pace, most, fence, keeping, changes, quiet }: Given) {
  let refusal: Refusal | null = null;
  const stopped = () => refusal ?? seen.refusal();
  const check = () => { const now = stopped(); if (now) throw stop(now); };
  const end = (why: Refusal): never => { refusal = why; throw stop(why); };
  const fails = (why: Safe, hushed: Safe): never => { throw stop({ ...refuse('failed', why), hushed }); };

  const sending = (address: string) => {
    // A call that stood in line may find the run ended.
    check();
    if (kept.requests.sent >= most) end(told('failed', safe`the run sent ${most} requests, the most it may; --most <n> raises it`));
    const site = new URL(address).origin;
    kept.sites.add(site);
    kept.requests.sent++;
    kept.requests.sites[site] = (kept.requests.sites[site] ?? 0) + 1;
  };
  const came = (address: string, method: string, status: number) => { kept.got.push({ call: safeUrl(address), method, status }); };

  async function ask(url: string, options?: CallOptions) {
    check();
    const got = await call({ tab, seen, sent, pace, fence, sending, came, keeping, changes, forbidden: kept.forbidden, quiet }, url, options);
    if ('no' in got) {
      if (got.ends) return end(got.no);
      throw stop(got.no);
    }
    const { status, headers, url: at, text, bytes } = got;
    const about = { status, headers, url: at, ok: status >= 200 && status < 300 };
    return bytes ? { ...about, bytes } : { ...about, text, json: () => JSON.parse(text) };
  }

  // One at a time where a page may be opened: two would navigate the one tab under each other.
  let last: Promise<unknown> = Promise.resolve();
  function paged(url: string, options?: CallOptions) {
    if (!options?.page) return ask(url, options);
    const mine = last.then(() => ask(url, options));
    last = mine.catch(() => { /* its own caller hears it */ });
    return mine;
  }

  /** A file of the results. A script need not wait for it: the run does. */
  function keep(name: string, content: string | Uint8Array) {
    const written = folder.write(name, asItIs(content));
    kept.writes.push(written.then(() => {}, (e: unknown) => {
      // Told as a refusal of the run; a script that awaits it gets it thrown too.
      const code = (e as NodeJS.ErrnoException).code;
      kept.unsaved.push({ ...refuse('failed', safe`"${name}" could not be saved: ${firstLine(e)}`), hushed: safe`a file that the script saves could not be saved${code ? safe` (${code})` : safe``}` });
    }));
    return written;
  }

  const tools = {
    call: paged,
    async step() {
      check();
      await turn.yield();
    },
    save(name: string, data: unknown) {
      check();
      if (!isPlainName(name)) return fails(safe`"${name}" is not a plain file name`, safe`a name to save under is not a plain file name`);
      const content = typeof data === 'string' || data instanceof Uint8Array ? data : `${JSON.stringify(data, null, 2)}\n`;
      kept.got.push({ file: name });
      return keep(name, content);
    },
    log(text: unknown) {
      const line = safeText(text);
      kept.log.push(line);
      say(line);
    },
  };
  /** What the script still does after this goes nowhere. */
  const lose = () => {
    refusal ??= seen.refusal() ?? told('failed', safe`the tab of the script is gone: it, its window or the browser was closed while the script ran`);
  };
  return { tools, stopped, lose };
}
