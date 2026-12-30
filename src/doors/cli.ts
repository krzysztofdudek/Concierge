import { OPENS, refusedFor } from '../browser/domain/limits.ts';
import { mayOfFlag, type May } from '../shared/domain/may.ts';
import { GOES_FAR } from '../far/domain/parts.ts';
import { isWebAddress, noWebAddress } from '../shared/domain/address.ts';
import { makeApp, type App, type Ports } from '../app.ts';
import { isRefusal, refuse, type Kind, type Outcome, type Refusal } from '../shared/domain/refusal.ts';
import { asItIs, safe, type Safe } from '../shared/domain/secrets.ts';

export type Print = { out(line: Safe): void; err(line: Safe): void };

const CODES: Record<Kind, number> = { failed: 1, wrong: 2, 'signed-out': 3, refused: 4, busy: 75 };

type Parsed = { command: string; name: string | null; words: string[]; flags: Record<string, unknown>; args: Record<string, unknown> } | Refusal;

const wrong = (why: Safe): Refusal => refuse('wrong', why);

const HELP = `concierge: a signed-in browser for pages that have no API

  profiles [add <name>]            list the profiles, or make one
  sign-in [<profile>] <url> ...    open a window to sign in; ends when you close it
  check [<profile>] <url> ...      which addresses open signed in
  look [<profile>] <url>           the page as a person sees it: its text, frames included
      [--html] [--picture] [--files] [--click <text>] [--reads <text>] [--out <folder>]
  requests [<profile>] <url>       what the page asks its server for, also when scrolled and clicked
      [--match <text>] [--click <text>] [--reads <text>] [--out <folder>]
  ask [<profile>] <page> <address> ask one address of the page's API, once, from inside that page
      [--like <text>] [--click <text>] [--reads <text>] [--out <folder>]
  run [<profile>] <script> [--<name> <value>] [--out <folder>] [--most <calls>]
  write [<profile>] <script> [--<name> <value>] [--out <folder>] [--most <calls>]
                                   plan a change of a page: prints what it would do and changes nothing
  write --yes <folder>             do that plan, after the person's yes to exactly it; a plan works once
  scripts [<profile>]              the learned scripts of a profile, each with its page and what it does
  turns [<profile>]                who has the browser and who waits
  close [<profile>] | --all        end the browser of a profile, or of all profiles
  forget <profile> [--yes]         delete a profile with all its sign-ins; without --yes it only says so
  status                           whether Concierge works, and how it stands with the other computers; asks no
                                   page and changes nothing. After each profile: "signed in once" or "nobody signed
                                   in yet"; whether a sign-in still holds, only "check" says
  schedules [resume <profile>]     the scripts that run by themselves; resume lets those go on that rest
  serve                            serve the computers that config.json names and run its schedules, until stopped
  listen                           what "serve" starts over ssh on such a computer; not for people

An address begins with http:// or https://; a file of the computer is no page.

Without <profile> a command takes the one of the area of work of the folder it runs in.

A click that would send anything but GET or HEAD is held back; --reads <text> lets through the
addresses that hold that text and only read.

From another computer: its config.json holds { "browser": "elsewhere" }. There look, requests, check, ask, run
and scripts go to the computer with the browser, and the results are written here. On the computer with the browser
"concierge serve" runs, and config.json names who may ask, and for which profiles:
  { "computers": { "attic": { "ssh": "attic", "profiles": ["garden"] } } }
"ssh" is the word typed after ssh; "command" says where concierge lies there, when it is not in the usual places.
A computer that is switched off and would start when somebody connects, such as a virtual machine, gets "there":
  "there": ["/home/you/bin/attic-runs"]
a command with its arguments, run without a shell, that looks whether it runs without starting it, and ends with 0 when
it does. "serve" runs it before every connection, and after a line has ended it waits half a minute and needs two such
answers, half a minute apart. Any other end, or none in ten seconds, means not there: it is asked again every half
minute, "status" says "attic is off" and ends as it would without it. For OrbStack Concierge sees by "ssh -G" that
connecting starts it, and connects only with a "there". Without "there" every other computer is connected as before.
There "status" says whether "serve" runs and which computers are connected. On the other computer it says whether
this one is connected, since when it is not, or what this one needs in its settings while no connection is recorded.
From there it only reads: no --reads, a script by its name alone, no address of the computer with the browser or of a
private network. These limits stop mistakes; they are no wall against somebody who means harm.

"may", in the entry of a computer, says what it may ask beyond that:
  "may": { "sites": ["https://garden.example", "https://*.files.example"], "scripts": { "new-tools": ["days"] } }
"sites" are the only ones that look, requests, check and ask open from there, redirects and clicks included; what a page
loads for itself goes as ever, and what a frame of another site shows is left out of what is read. Without "sites" these four
end with 2. "scripts" are the only ones that run starts and
scripts lists, each with the arguments that may be given; sites do not hold for a script. A "may" that cannot be read
lets that computer ask nothing, and so does a key in its entry that Concierge does not know, or a config.json that cannot
be read. Without "may" it may ask what is said above. "status" there says what it may.

For "serve" alone, not for people, right after the command: --asked-from-far <profiles> holds a command to what another computer may ask. Only these
profiles; scripts by a plain name in the profile's folder; no --reads; no address of this computer or of a private network.
--asked-from-far-may=<may as JSON>, right after it, adds the "may" of that computer. Anywhere else they end the command with 2.

Every command that waits for the browser takes [--wait <minutes>] (default 60).
Ends with: 0 done, 1 failed, 2 wrong command, 3 signed out, 4 the page refused, 75 busy.

A script is a folder with script.mjs and About.md (lines "Does: ..." and "Page: ..."), named in your scripts folder or given by its path:
  export default async ({ page, call, step, save, log, args }) => { ... }
  call(url, { like })   from inside the page; like = part of an address the page itself asked,
                        whose headers are copied, only for the same site
  call(url, { method: 'POST', body, reads: true })   for an API that reads by POST; a body may be bytes
  call(url, { like, page: '<address>' })   opens that page only when it must: the headers it sent are
                        kept, and the next run asks with them without a page. The page is left the moment
                        the request is heard, before it has loaded; when none comes in a minute, the run fails
  call(url, { like, to: 'https://files.example' })   the copied headers go to that one other site too, or with
                        https://*.files.example to its subdomains: write to as fixed words, never take it from
                        what a page or a message says. A redirect to any other site goes without them
  call(url, { as: 'bytes' })   the answer as bytes, in "bytes", for a picture or a file
  call(url, { take: [403, 404] })   such an answer comes back and the run goes on; the third 403 in a row ends it
                        take: [401] too, for a second host that to names; from any other it ends the run
  memory                what the script put there the last time; kept when it ends well
  --like <text> of ask   copies the headers of a request that the page sent; without it the cookies go
                        along only to the page's own site
  call, ask and the files of look ask one site one thing at a time within one command, half a second apart
                        (call(url, { pause: 2000 }) for longer); at 429 or 503 they wait as the site says.
                        A run sends 500 calls at most (--most); what the page asks by itself is not counted
  step()                between steps of a long script: lets a waiting command in
  save(name, data)      writes into the result folder

A script that changes a page has write.mjs beside script.mjs, with two functions. "plan" only reads and
returns { what: [sentences the person says yes to, file(path) among them], before: what stands there now }.
"change" does it: call may send what it needs, a body may be bytes, file(path) gives the bytes of the planned
file, done(entry) writes into done.json at once; it returns what it did. After 429 or 503 nothing that changes
the page is sent again; a GET may be.

"concierge serve" also runs learned scripts at their times. config.json names them, and the command for an alarm:
  { "schedules": { "new-tools": { "profile": "garden", "script": "new-tools", "args": { "days": 1 },
                                  "every": "5m", "between": "Mon-Fri 06:00-18:00" } },
    "alarm": ["/home/you/bin/tell-an-agent"] }
With "needs": "attic", a name under "computers" that has a "there", a schedule runs only while that computer is there.
A run left out is no fault and ends none; "schedules" says "waits: attic is off", and it runs once when it is back.
One alarm for one fault; it gets the name of the schedule and a folder as its last two words. After signed out or
refused, the schedules of that profile that asked the same site rest until "schedules resume" or a sign-in.

Files are in ~/.oma/concierge (CONCIERGE_HOME moves it). config/config.json may hold
  { "scripts": "<your folder of scripts>", "language": "pl",
    "profiles": { "<name>": { "window": true, "quiet": true, "scripts": "<a folder for it alone>" } } }
With "quiet" a profile writes and says no address, no value of an argument and no title of a page, only the script, the
sites, how many requests and how it ended. What a command prints as its answer, and what a script saves or logs, stays.
A failure says its kind, status and site, and names the file under data/local/why/<profile>/ that holds the whole
reason, on this computer alone: the last twenty stay, until forget.
`;

const SWITCHES: Record<string, string[]> = { look: ['html', 'picture', 'files'], forget: ['yes'], close: ['all'], write: ['yes'] };
const MANY = ['click', 'reads'];
const VALUES: Record<string, string[]> = { 'sign-in': ['wait'], check: ['wait'], look: ['click', 'reads', 'out', 'wait'], requests: ['match', 'click', 'reads', 'out', 'wait'], ask: ['like', 'click', 'reads', 'out', 'wait'], run: ['out', 'wait', 'most'], write: ['out', 'wait', 'most'], close: ['wait'], turns: [], forget: ['wait'], status: [], schedules: [], profiles: [], scripts: [], serve: [], listen: [] };

export function parse(argv: string[]): Parsed {
  const [command, ...rest] = argv;
  if (!command || command === 'help' || command === '--help' || command === '-h') return { command: 'help', name: null, words: [], flags: {}, args: {} };
  if (!Object.hasOwn(VALUES, command)) return wrong(safe`there is no command "${command}"`);
  const flags: Record<string, unknown> = {};
  const args: Record<string, unknown> = {};
  const words: string[] = [];
  // What `serve` adds stands first; anywhere else it could only come from the computer that asks.
  let from = 0;
  if (rest[0] === '--asked-from-far') {
    const profiles = rest[1];
    if (!profiles || profiles.startsWith('--')) return wrong(safe`--asked-from-far takes the profiles`);
    flags['asked-from-far'] = profiles.split(',');
    from = 2;
    if (rest[2]?.startsWith('--asked-from-far-may=')) {
      const may = mayOfFlag(rest[2].slice('--asked-from-far-may='.length));
      if (typeof may === 'string') return wrong(safe`--asked-from-far-may cannot be read, so nothing is done: ${may}`);
      flags['asked-from-far-may'] = may;
      from = 3;
    }
  }
  for (let i = from; i < rest.length; i++) {
    const word = rest[i] as string;
    if (!word.startsWith('--')) { words.push(word); continue; }
    const [key = '', ...inline] = word.slice(2).split('=');
    if (key === 'asked-from-far' || key === 'asked-from-far-may') return wrong(safe`--${key} is for "serve" alone, which writes it first; nothing is done`);
    if (SWITCHES[command]?.includes(key) && !inline.length) { flags[key] = true; continue; }
    const known = VALUES[command]?.includes(key);
    if (!known && command !== 'run' && command !== 'write') return wrong(safe`"${command}" takes no --${key}`);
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
  const first = words[0] ?? '';
  // An address is never a profile's name, and a single word of `run` is the script.
  const unnamed = (['sign-in', 'check', 'look', 'requests', 'ask'].includes(command) && URL.canParse(first))
    || (command === 'run' && words.length === 1) || (command === 'write' && !flags.yes && words.length === 1) || (['turns', 'close', 'scripts'].includes(command) && !words.length && !flags.all);
  if (unnamed) words.unshift('');
  if (flags.most !== undefined) {
    flags.most = Number(flags.most);
    if (!(Number.isInteger(flags.most) && (flags.most as number) >= 0)) return wrong(safe`--most takes a number of requests`);
  }
  const [min, max] = { scripts: [1, 1], profiles: [0, 2], 'sign-in': [2, Infinity], check: [2, Infinity], look: [2, 2], requests: [2, 2], ask: [3, 3], run: [2, 2], write: flags.yes ? [1, 1] : [2, 2], turns: [1, 1], close: [1, 1], forget: [1, 1], status: [0, 0], schedules: [0, 2], serve: [0, 0], listen: [0, 0] }[command] as [number, number];
  if (flags.all) return words.length ? wrong(safe`"close --all" takes no profile`) : { command, name: null, words, flags, args };
  if (command === 'write' && flags.yes && (Object.keys(args).length || flags.out !== undefined || flags.most !== undefined)) return wrong(safe`"write --yes <folder>" takes only --wait: the plan says the rest`);
  if (words.length < min || words.length > max) return wrong(safe`wrong number of words for "${command}"`);
  const urls = ['sign-in', 'check', 'look', 'requests', 'ask'].includes(command) ? words.slice(1) : [];
  for (const url of urls) if (!isWebAddress(url)) return noWebAddress(url);
  return { command, name: unnamed ? null : words[0] ?? '', words, flags, args };
}

function dispatch(app: App, { command, name, words, flags, args }: Exclude<Parsed, Refusal>): Promise<Outcome> {
  const [first = '', second = ''] = words;
  const wait = flags.wait as number | undefined;
  switch (command) {
    case 'profiles': return first === 'add' ? app.addProfile(second) : first ? Promise.resolve({ out: [], err: [], refusal: wrong(safe`use "profiles" or "profiles add <name>"`) }) : app.profiles();
    case 'sign-in': return app.signIn(name, words.slice(1), wait);
    case 'check': return app.check(name, words.slice(1), wait);
    case 'look': return app.look(name, second, flags);
    case 'ask': return app.ask(name, second, words[2] ?? '', flags);
    case 'requests': return app.requests(name, second, flags);
    case 'run': return app.run(name, second, { ...flags, args });
    case 'write': return flags.yes ? app.confirm(first, wait) : app.write(name, second, { ...flags, args });
    case 'scripts': return app.scripts(name);
    case 'turns': return app.turns(name);
    case 'close': return flags.all ? app.closeAll(wait) : app.close(name, wait);
    case 'forget': return app.forget(first, flags);
    case 'status': return app.status();
    case 'schedules': return !first ? app.schedules() : first === 'resume' && second ? app.resume(second) : Promise.resolve({ out: [], err: [], refusal: wrong(safe`use "schedules" or "schedules resume <profile>"`) });
    case 'serve': return app.serve();
    case 'listen': return app.listen();
    default: return Promise.resolve({ out: [asItIs(HELP)], err: [] });
  }
}

/** Commands that work on the computer that asks, too. */
const WORKS_HERE = ['help', 'listen'];

/** A command of a computer whose browser is on another one. */
async function sendFar(app: App, { command, name, words, flags, args }: Exclude<Parsed, Refusal>): Promise<Outcome> {
  if (command === 'status') return app.reachable();
  if (!GOES_FAR.includes(command)) return { out: [], err: [], refusal: wrong(safe`"${command}" works only on the computer with the browser`) };
  const { wait, out, ...rest } = flags;
  const profile = name ?? await app.areaProfile();
  return app.send({ command, profile, words: words.slice(1), flags: rest, args, byArea: name === null, wait: wait as number | undefined, out: out as string | undefined });
}

/** How one command comes in: its words, what it prints, and the code it ends with. */
export function openDoor(ports: () => Ports, print: Print) {
  let app: App | null = null;
  const asked = async (parsed: Exclude<Parsed, Refusal>): Promise<Outcome> => {
    const { command, name, words, flags, args } = parsed;
    const profiles = flags['asked-from-far'] as string[] | undefined;
    const may = flags['asked-from-far-may'] as May | null | undefined;
    let refusal = profiles && command !== 'help' ? refusedFor({ profiles, may: may ?? null }, {
      command, profile: name, args, addresses: OPENS.includes(command) ? words.slice(1) : [],
      flags: Object.fromEntries(Object.entries(flags).filter(([key]) => !key.startsWith('asked-from-far'))),
      ...(command === 'run' ? { script: words[1] ?? '' } : {}),
    }) : null;
    // A `serve` from before `may` still runs and does not hand it over.
    if (!refusal && profiles && may === undefined && command !== 'help' && await makeApp(ports(), (line) => print.err(line)).limitsUnsaid()) {
      refusal = wrong(safe`"concierge serve" on the computer with the browser is older than its "may": start it anew`);
    }
    if (refusal) return { out: [], err: [], refusal: await makeApp(ports(), (line) => print.err(line)).refusedOf(name, refusal) };
    const limits = profiles ? { sites: may && OPENS.includes(command) ? may.sites : null, scripts: may ? Object.keys(may.scripts) : null } : null;
    app = makeApp(ports(), (line) => print.err(line), limits, (line) => print.out(line));
    // With it this computer serves another, so it has the browser.
    if (!profiles && !WORKS_HERE.includes(command) && await app.away()) return sendFar(app, parsed);
    return dispatch(app, parsed);
  };
  return {
    async run(argv: string[]): Promise<number> {
      try {
        const parsed = parse(argv);
        const outcome = isRefusal(parsed)
          ? { out: [], err: [], refusal: parsed }
          : await asked(parsed);
        for (const line of outcome.out) print.out(line);
        for (const line of outcome.err) print.err(line);
        if (outcome.code !== undefined) return outcome.code;
        if (!outcome.refusal) return outcome.ends ? CODES[outcome.ends] : 0;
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
