import { makeApp, type App, type Ports } from '../app.ts';
import { isRefusal, refuse, type Kind, type Outcome, type Refusal } from '../shared/domain/refusal.ts';
import { asItIs, safe, type Safe } from '../shared/domain/secrets.ts';

export type Print = { out(line: Safe): void; err(line: Safe): void };

const CODES: Record<Kind, number> = { failed: 1, wrong: 2, 'signed-out': 3, refused: 4, busy: 75 };

type Parsed = { command: string; words: string[]; flags: Record<string, unknown>; args: Record<string, unknown> } | Refusal;

const wrong = (why: Safe): Refusal => refuse('wrong', why);

const HELP = `concierge: a signed-in browser for pages that have no API

  profiles [add <name>]            list the profiles, or make one
  sign-in <profile> <url> ...      open a window to sign in; ends when you close it
  check <profile> <url> ...        which addresses open signed in
  look <profile> <url>             the page as a person sees it: its text, frames included
      [--html] [--picture] [--files] [--click <text>] [--reads <text>] [--out <folder>]
  requests <profile> <url>         what the page asks its server for, also when scrolled and clicked
      [--match <text>] [--click <text>] [--reads <text>] [--out <folder>]
  run <profile> <script> [--<name> <value>] [--out <folder>]
  scripts                          the learned scripts, each with its page and what it does
  turns <profile>                  who has the browser and who waits
  close <profile>                  end the browser of a profile

A click that would send anything but GET or HEAD is held back; --reads <text> lets through the
addresses that hold that text and only read.

Every command that waits for the browser takes [--wait <minutes>] (default 60).
Ends with: 0 done, 1 failed, 2 wrong command, 3 signed out, 4 the page refused, 75 busy.

A script is a folder with script.mjs and About.md (lines "Does: ..." and "Page: ..."), named in your scripts folder or given by its path:
  export default async ({ page, call, step, save, log, args }) => { ... }
  call(url, { like })   from inside the page; like = part of an address the page itself asked,
                        whose headers are copied, only for the same site
  call(url, { method: 'POST', body, reads: true })   for an API that reads by POST
  step()                between steps of a long script: lets a waiting command in
  save(name, data)      writes into the result folder

Files are in ~/.oma/concierge (CONCIERGE_HOME moves it). config/config.json may hold
  { "scripts": "<your folder of scripts>", "profiles": { "<name>": { "window": true } } }
`;

const SWITCHES: Record<string, string[]> = { look: ['html', 'picture', 'files'] };
const MANY = ['click', 'reads'];
const VALUES: Record<string, string[]> = { 'sign-in': ['wait'], check: ['wait'], look: ['click', 'reads', 'out', 'wait'], requests: ['match', 'click', 'reads', 'out', 'wait'], run: ['out', 'wait'], close: ['wait'], turns: [], profiles: [], scripts: [] };

export function parse(argv: string[]): Parsed {
  const [command, ...rest] = argv;
  if (!command || command === 'help' || command === '--help' || command === '-h') return { command: 'help', words: [], flags: {}, args: {} };
  if (!Object.hasOwn(VALUES, command)) return wrong(safe`there is no command "${command}"`);
  const flags: Record<string, unknown> = {};
  const args: Record<string, unknown> = {};
  const words: string[] = [];
  for (let i = 0; i < rest.length; i++) {
    const word = rest[i] as string;
    if (!word.startsWith('--')) { words.push(word); continue; }
    const [key = '', ...inline] = word.slice(2).split('=');
    if (SWITCHES[command]?.includes(key) && !inline.length) { flags[key] = true; continue; }
    const known = VALUES[command]?.includes(key);
    if (!known && command !== 'run') return wrong(safe`"${command}" takes no --${key}`);
    let value = inline.length ? inline.join('=') : undefined;
    if (value === undefined && rest[i + 1] !== undefined && !rest[i + 1]?.startsWith('--')) value = rest[++i];
    if (known) {
      if (value === undefined) return wrong(safe`--${key} needs a value`);
      if (MANY.includes(key)) ((flags[key] ??= []) as string[]).push(value);
      else flags[key] = value;
    } else args[key] = value ?? true;
  }
  if (flags.wait !== undefined) {
    flags.wait = Number(flags.wait);
    if (!((flags.wait as number) >= 0)) return wrong(safe`--wait takes minutes`);
  }
  const [min, max] = { scripts: [0, 0], profiles: [0, 2], 'sign-in': [2, Infinity], check: [2, Infinity], look: [2, 2], requests: [2, 2], run: [2, 2], turns: [1, 1], close: [1, 1] }[command] as [number, number];
  if (words.length < min || words.length > max) return wrong(safe`wrong number of words for "${command}"`);
  const urls = ['sign-in', 'check', 'look', 'requests'].includes(command) ? words.slice(1) : [];
  for (const url of urls) if (!URL.canParse(url)) return wrong(safe`"${url}" is not a full address`);
  return { command, words, flags, args };
}

function dispatch(app: App, { command, words, flags, args }: Exclude<Parsed, Refusal>): Promise<Outcome> {
  const [first = '', second = ''] = words;
  const wait = flags.wait as number | undefined;
  switch (command) {
    case 'profiles': return first === 'add' ? app.addProfile(second) : first ? Promise.resolve({ out: [], err: [], refusal: wrong(safe`use "profiles" or "profiles add <name>"`) }) : app.profiles();
    case 'sign-in': return app.signIn(first, words.slice(1), wait);
    case 'check': return app.check(first, words.slice(1), wait);
    case 'look': return app.look(first, second, flags);
    case 'requests': return app.requests(first, second, flags);
    case 'run': return app.run(first, second, { ...flags, args });
    case 'scripts': return app.scripts();
    case 'turns': return app.turns(first);
    case 'close': return app.close(first, wait);
    default: return Promise.resolve({ out: [asItIs(HELP)], err: [] });
  }
}

/** How one command comes in: its words, what it prints, and the code it ends with. */
export function openDoor(ports: () => Ports, print: Print) {
  let app: App | null = null;
  return {
    async run(argv: string[]): Promise<number> {
      try {
        const parsed = parse(argv);
        const outcome = isRefusal(parsed)
          ? { out: [], err: [], refusal: parsed }
          : await dispatch((app = makeApp(ports(), (line) => print.err(line))), parsed);
        for (const line of outcome.out) print.out(line);
        for (const line of outcome.err) print.err(line);
        if (!outcome.refusal) return 0;
        print.err(safe`concierge: ${outcome.refusal.why}`);
        if (outcome.refusal.refused === 'wrong') print.err(safe`see "concierge help"`);
        return CODES[outcome.refusal.refused];
      } catch (e) {
        // The one place a fault ends up: the person gets its sentence.
        print.err(safe`concierge: ${String((e as Error).message).split('\n')[0]}`);
        return 1;
      }
    },
    /** Ctrl-C ends with 130, a request to end with 143. */
    async stop(code: 130 | 143): Promise<number> {
      await app?.stop();
      return code;
    },
  };
}
