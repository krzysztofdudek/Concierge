import { done, failed, refuse, type Kind, type Outcome } from '../../shared/domain/refusal.ts';
import { asItIs, safe, safeText, type Safe } from '../../shared/domain/secrets.ts';
import { folderLabel, isPlainName } from '../../shared/domain/names.ts';
import type { Clock } from '../../shared/ports/clock.ts';
import type { ResultFolder, Results } from '../../shared/ports/results.ts';
import type { Program } from '../../shared/ports/program.ts';
import type { Parts } from '../domain/parts.ts';
import { COMPUTER, FOLDER } from '../domain/talk.ts';
import type { Line, Wire } from '../ports/wire.ts';
import { heard, type Heard } from './heard.ts';

export type Sending = { clock: Clock; wire: Wire; program: Program; results: Results; say(line: Safe): void; print(line: Safe): void; lines: Set<Line>; stopping?: boolean };

export type Sent = Parts & { wait?: number; out?: string; byArea?: boolean };

const WAIT = 60;

const bytes = (parts: string[]): Uint8Array => {
  const whole = parts.map((part) => Uint8Array.from(atob(part), (c) => c.charCodeAt(0)));
  const out = new Uint8Array(whole.reduce((sum, one) => sum + one.length, 0));
  whole.reduce((at, one) => { out.set(one, at); return at + one.length; }, 0);
  return out;
};

function label({ command, words }: Parts): string {
  const [first = ''] = words;
  if (command === 'run') return first;
  return URL.canParse(first) ? `${command} ${new URL(first).host}` : command;
}

/** How long a line that is there has to greet, however short the wait for the browser is. */
const GREETS = 5000;

/** Waits for a line that the computer with the browser answers on. Nothing is sent before that, so it may try again. */
async function reach(at: Sending, until: number): Promise<{ line: Line; got: Heard; name: string } | Outcome | null> {
  let said = false;
  const waits = () => {
    if (!said) at.say(safe`waits for the computer with the browser`);
    said = true;
  };
  for (;;) {
    let line = await at.wire.call();
    if (!line) {
      waits();
      if (!(await at.clock.wait(async () => !!at.stopping || !!(line = await at.wire.call()), until)) || !line) return null;
    }
    at.lines.add(line);
    const got = heard(line);
    const greeted = Math.max(until, at.clock.now() + GREETS);
    for (;;) {
      if (!said && !(await at.clock.wait(() => got.news() || !!at.stopping, Math.min(greeted, at.clock.now() + 3000)))) waits();
      if (!(await at.clock.wait(() => got.news() || !!at.stopping, greeted)) || at.stopping) return null;
      const message = got.came.shift();
      if (!message) break;
      if (message.t === 'waits') waits();
      if (message.t === 'peer') return { line, got, name: String(message.name) };
      if (message.t === 'end') return failed(refuse('failed', safeText(message.why)));
    }
    at.lines.delete(line);
  }
}

/** Has the computer with the browser run a command, and brings here what it says and writes. */
export async function send(at: Sending, { wait = WAIT, out, byArea, ...parts }: Sent): Promise<Outcome> {
  const until = at.clock.now() + wait * 60_000;
  const found = await reach(at, until);
  if (!found) return failed(refuse('busy', safe`the computer with the browser did not answer in ${wait} minutes`));
  if ('out' in found) return found;
  const { line, got, name } = found;
  if (byArea && parts.profile !== null) at.say(safe`profile: ${parts.profile} (the area of this folder), on ${name}`);
  line.send({ t: 'ask', ...parts, wait: Math.max(0, (until - at.clock.now()) / 60_000) });

  let folder: ResultFolder | null = null;
  const here = async () => (folder ??= await at.results.folder(folderLabel(label(parts)), out));
  const named = (text: string) => text.replaceAll(COMPUTER, name);
  const pieces = new Map<string, string[]>();
  const leftOut: string[] = [];
  let result: Uint8Array | null = null;
  /** `result.json` is written last, with what was left out under `missing`. */
  const finish = async () => {
    if (!result) return;
    let text = named(new TextDecoder().decode(result)).replaceAll(FOLDER, (await here()).path);
    if (leftOut.length) {
      try {
        const whole = JSON.parse(text) as { missing?: unknown[] };
        text = `${JSON.stringify({ ...whole, missing: [...(whole.missing ?? []), ...leftOut] }, null, 2)}\n`;
      } catch {
        // One that broke off half way stays as it came; the lines said what was left out.
      }
    }
    await (await here()).write('result.json', asItIs(text));
  };
  const keep = async (file: string, data: Uint8Array) => {
    if (file === 'result.json') result = data;
    else await (await here()).write(file, asItIs(data));
  };

  for (;;) {
    await at.clock.wait(() => got.news() || !!at.stopping, Infinity);
    if (at.stopping) return done();
    const message = got.came.shift();
    if (message?.t === 'out') {
      let text = String(message.line);
      if (text.includes(FOLDER)) text = text.replaceAll(FOLDER, (await here()).path);
      (message.to === 'out' ? at.print : at.say)(safeText(named(text)));
    } else if (message?.t === 'piece') {
      // A name from the other computer is checked as one from the command line.
      const file = String(message.file);
      if (!isPlainName(file)) {
        const why = safe`left out, for its name is not a plain file name: ${safeText(file)}`;
        at.say(why);
        leftOut.push(why);
        continue;
      }
      const parts = pieces.get(file) ?? [];
      parts.push(String(message.data));
      pieces.set(file, parts);
      if (!message.last) continue;
      pieces.delete(file);
      await keep(file, bytes(parts));
    } else if (message?.t === 'end' && !message.broken) {
      line.close();
      await finish();
      if (message.why !== undefined) return failed(refuse('failed', safeText(message.why)));
      return { ...done(), code: Number(message.code) };
    } else if (message?.t === 'end' || (!message && got.over)) {
      for (const [file, parts] of pieces) await keep(file, bytes(parts));
      await finish();
      const kept = folder as ResultFolder | null;
      if (kept) await kept.write('NOT-WHOLE.txt', asItIs(`The connection to ${name} broke: what is in this folder is not whole.\n`));
      const lost = safe`the connection to ${name} broke before the command ended; nothing is asked a second time by itself`;
      return failed(refuse('failed', kept ? safe`${lost}. What came is in ${kept.path} and is not whole` : lost));
    }
  }
}

/** The time of day, with the day before it when that was not today. */
function when(at: number, now: number): string {
  const [then, today] = [new Date(at), new Date(now)];
  const time = then.toTimeString().slice(0, 8);
  if (then.toDateString() === today.toDateString()) return time;
  const two = (n: number) => String(n).padStart(2, '0');
  return `${then.getFullYear()}-${two(then.getMonth() + 1)}-${two(then.getDate())} ${time}`;
}

/** What `status` says while the computer with the browser is not here: whether it ever was, and if not, what that one needs. */
async function notConnected({ program, clock }: Sending): Promise<Safe> {
  const last = await program.lastHeard();
  if (last) return safe`waits for you: ${safeText(last.name)} was connected and is not now, since ${when(last.at, clock.now())} (it may sleep). If it is awake, see that "concierge serve" runs there`;
  const name = safeText(program.name);
  return safe`waits for you: no connection to a computer with a browser is recorded here yet. On the computer with the browser, config.json names this one, "computers": { "${name}": { "ssh": "<the word typed after ssh to get here>", "profiles": ["<profile>"] } }, and "concierge serve" runs there`;
}

/** What `status` says on the asking computer. */
export async function reachable(at: Sending, version: string): Promise<Outcome> {
  const no = (why: Safe, ends: Kind): Outcome => ({ out: [safe`concierge ${version} ${why}`], err: [], ends });
  const line = await at.wire.call();
  if (!line) return no(await notConnected(at), 'signed-out');
  at.lines.add(line);
  const got = heard(line);
  let name = '';
  let said = '';
  const until = at.clock.now() + 15_000;
  while (await at.clock.wait(() => got.news() || !!at.stopping, until)) {
    const message = got.came.shift();
    if (!message || message.t === 'waits') break;
    if (message.t === 'peer') {
      name = String(message.name);
      line.send({ t: 'ask', command: 'status' });
    }
    if (message.t === 'out') said = String(message.line).replaceAll(COMPUTER, name);
    if (message.t === 'end') {
      line.close();
      if (message.why !== undefined) return no(safe`is broken: ${safeText(message.why)}`, 'failed');
      return { out: [safe`concierge ${version} ${safeText(said)}`], err: [] };
    }
  }
  line.close();
  return no(await notConnected(at), 'signed-out');
}
