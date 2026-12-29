import { done, failed, firstLine, kindOf, refuse, type Outcome } from '../../shared/domain/refusal.ts';
import { asItIs, safe, safeText, type Safe } from '../../shared/domain/secrets.ts';
import { quietProfile } from '../../shared/domain/config.ts';
import { isPlainName } from '../../shared/domain/names.ts';
import type { Clock } from '../../shared/ports/clock.ts';
import { withoutFolders, withoutPaths, withoutPathsInMissing } from '../domain/folders.ts';
import { computersOf, scheduled, type Computer } from '../domain/computers.ts';
import type { May } from '../../shared/domain/may.ts';
import { argvOf, partsOf, type Parts } from '../domain/parts.ts';
import { BEAT, COMPUTER, FOLDER, older, PIECE, SILENT, WIRE } from '../domain/talk.ts';
import type { Program, Running } from '../../shared/ports/program.ts';
import type { Line, Over, Wire } from '../ports/wire.ts';
import { heard, type Heard } from './heard.ts';

export type Serving = { clock: Clock; wire: Wire; program: Program; say(line: Safe): void; stopping?: boolean;
  /** Keeps the whole reason of a failure of a quiet profile, and says where: for this computer and for another one. */
  keepWhy(profile: string, reason: Safe, said: Safe): Promise<{ here: Safe; there: Safe }> };

type Job = { stopped: boolean; finished: boolean; running: Running | null };
type Link = { computer: Computer; line: Line | null; got: Heard | null; ready: boolean; last: number; beat: number; next: number; delay: number; jobs: Map<number, Job>; taken: boolean; toldTaken: boolean };

const FIRST_DELAY = 1000;
const MOST_DELAY = 15_000;
const TICK = 1000;
/** How long a computer whose desk another `serve` took is left to it. */
const AWAY = 10 * 60_000;
/** How long a command has to end after it was told to. */
const GRACE = 5000;
/** How long a file that is just being saved is given before it is read again. */
const SAVING = 500;

/** What `status` on the asking computer says of `may`. */
function allowed({ sites, scripts }: May): string {
  const opens = sites?.length ? `look, requests, check and ask on ${sites.join(', ')}` : 'no look, requests, check or ask';
  const runs = Object.entries(scripts).map(([name, args]) => `${name} (${args.length ? args.map((one) => `--${one}`).join(' ') : 'no argument'})`);
  return `; it may: ${opens}; ${runs.length ? `run and list ${runs.join(', ')}` : 'run no script'}`;
}

const base64 = (bytes: Uint8Array): string => {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
};

/** Holds a line to each computer of `config.json` and runs what they ask, until it is stopped. */
/** `beside` is what else this `serve` does until it is stopped; it begins once no other one runs. */
export async function serve(at: Serving, beside: () => Promise<void> = async () => {}): Promise<Outcome> {
  const { clock, program, wire, say } = at;
  if (!(await program.claim())) return failed(refuse('failed', safe`another "concierge serve" runs on this computer`));
  await endLeft();
  await program.clean();
  const other = beside();
  // Only a fault of it ends this loop.
  const broke = other.then(() => new Promise<never>(() => {}));
  broke.catch(() => { /* heard by the loop below */ });
  const links = new Map<string, Link>();
  const running = new Set<Promise<void>>();
  let computers: Computer[] = [];
  let lastSaid = '';
  let tick = clock.now();
  let written = '';

  async function settings() {
    const read = await program.settings();
    const { computers: listed, problems } = 'broken' in read ? { computers, problems: [read.broken] } : computersOf(read.config);
    const trouble = problems.join('; ') || (listed.length || ('config' in read && scheduled(read.config)) ? '' : 'config.json names no computer under "computers"');
    if (trouble !== lastSaid && trouble) say(safe`${trouble}`);
    lastSaid = trouble;
    computers = listed;
    return 'broken' in read ? read.broken : null;
  }

  /** `config.json` for one ask, with a second look at one that cannot be read; what is wrong with it, or null. */
  async function current(): Promise<string | null> {
    if ((await settings()) === null) return null;
    const until = clock.now() + SAVING;
    await clock.wait(() => false, until);
    return settings();
  }

  function halt(job: Job) {
    if (job.stopped || job.finished) return;
    job.stopped = true;
    job.running?.stop();
    void clock.wait(() => job.finished, clock.now() + GRACE).then((ended) => { if (!ended) job.running?.kill(); });
  }

  /** What an earlier `serve` left running ends before its folders are removed. */
  async function endLeft() {
    const ended = Promise.all((await program.left()).map((old) => {
      const job: Job = { stopped: false, finished: false, running: old };
      halt(job);
      return old.done.then(() => { job.finished = true; });
    }));
    // One that is killed and still there, as a process nobody reaps, must not keep every computer waiting.
    let gone = false;
    void ended.then(() => { gone = true; });
    await Promise.race([ended, clock.wait(() => gone, clock.now() + 2 * GRACE)]);
  }

  /** Stops what a line asked for; each job removes its own folder. */
  function drop(link: Link) {
    for (const job of link.jobs.values()) halt(job);
    // The next line numbers its asks from 1 again, while these may still be stopping.
    link.jobs = new Map();
    link.line?.close();
    link.line = link.got = null;
    link.ready = false;
  }

  const folders = [program.places.home, program.places.user];

  const answer = (line: Line, id: number, code: number, why: string) => {
    line.send({ t: 'out', id, to: code ? 'err' : 'out', line: why });
    line.send({ t: 'end', id, code });
  };
  const nothing = (broken: string) => `the computer with the browser lets this one ask nothing, its entry in config.json there is broken: ${broken}`;
  const unread = (why: string) => `the computer with the browser lets this one ask nothing while its config.json cannot be read: ${withoutPaths(why, folders)}`;
  const refuseAll = (line: Line, id: number, broken: string) => answer(line, id, 2, `concierge: ${nothing(broken)}`);

  async function work(link: Link, line: Line, id: number, parts: Parts, wait: unknown, job: Job) {
    if (job.stopped) return;
    say(safe`${link.computer.name} asks: ${parts.command}${parts.profile === null ? safe`` : safe` (${parts.profile})`}`);
    // The limits as they are now: what was taken out of them is gone for this ask.
    const unreadable = await current();
    if (job.stopped) return;
    if (unreadable !== null) return answer(line, id, 2, `concierge: ${unread(unreadable)}`);
    const scratch = await program.scratch();
    const scrubbed = (text: string) => withoutFolders(text.replaceAll(scratch.path, FOLDER), folders);
    try {
      if (job.stopped) return;
      const now = computers.find((one) => one.name === link.computer.name);
      const may = now?.may ?? null;
      if (typeof may === 'string') return refuseAll(line, id, may);
      job.running = program.start(argvOf(parts, { profiles: now?.profiles ?? [], may, out: scratch.path, wait }), (to, text) => line.send({ t: 'out', id, to, line: to === 'err' ? withoutPaths(scrubbed(text), folders) : scrubbed(text) }));
      const code = await job.running.done;
      say(safe`${parts.command} of ${link.computer.name} ended ${code}`);
      if (!job.stopped) for (const { name, data } of await scratch.files()) {
        // Only the name goes: the asking computer says that it is missing.
        if (!isPlainName(name)) { line.send({ t: 'piece', id, file: name, data: '', last: true }); continue; }
        const whole = name === 'result.json' ? new TextEncoder().encode(withoutPathsInMissing(scrubbed(new TextDecoder().decode(data)), folders)) : data;
        for (let from = 0; from === 0 || from < whole.length; from += PIECE) {
          line.send({ t: 'piece', id, file: name, data: base64(whole.subarray(from, from + PIECE)), last: from + PIECE >= whole.length });
        }
      }
      if (!job.stopped) line.send({ t: 'end', id, code });
    } finally {
      await scratch.remove();
    }
  }

  function take(link: Link, message: Record<string, unknown>) {
    const line = link.line!;
    const id = message.id as number;
    if (message.t === 'ready') {
      link.delay = FIRST_DELAY;
      link.ready = message.wire === WIRE;
      line.send({ t: 'hello', wire: WIRE, name: program.name });
      say(link.ready ? safe`connected to ${link.computer.name}` : safe`${link.computer.name} speaks another version: update concierge on ${older(message.wire, link.computer.name)}`);
    } else if (message.t === 'there') {
      line.send({ t: 'here', id });
    } else if (message.t === 'stop') {
      const job = link.jobs.get(id);
      if (job) halt(job);
    } else if (message.t === 'taken') {
      link.taken = true;
      if (!link.toldTaken) say(safe`another "concierge serve" took over ${link.computer.name}: this one comes back to it in ten minutes`);
      link.toldTaken = true;
    } else if (message.t === 'ask' && link.ready && typeof id === 'number' && !link.jobs.has(id)) {
      const end = (code: number, why: string) => answer(line, id, code, why);
      if (message.command === 'status') {
        const said: Promise<void> = current().then((unreadable) => {
          const { may, profiles } = computers.find((one) => one.name === link.computer.name) ?? link.computer;
          const why = unreadable !== null ? unread(unreadable) : typeof may === 'string' ? nothing(may) : null;
          if (why !== null) line.send({ t: 'end', id, code: 1, why });
          else end(0, `works: ${COMPUTER} answers; this computer may use: ${profiles.join(', ')}${may ? allowed(may as May) : ''}`);
        }).then(() => { running.delete(said); });
        running.add(said);
        return;
      }
      const parts = partsOf(message);
      if (!parts) return end(2, 'concierge: this is no command for another computer');
      const job: Job = { stopped: false, finished: false, running: null };
      const { jobs } = link;
      jobs.set(id, job);
      const over: Promise<void> = work(link, line, id, parts, message.wait, job)
        .catch(async (e: unknown) => {
          // Whatever one ask throws ends that ask alone, and is told to whoever asked.
          const settings = await program.settings();
          const quiet = parts.profile !== null && 'config' in settings && quietProfile(settings.config, parts.profile);
          const reason = safeText(firstLine(e));
          const kept = quiet ? await at.keepWhy(parts.profile!, reason, kindOf(e)) : null;
          say(safe`${parts.command} of ${link.computer.name} failed: ${kept ? kept.here : reason}`);
          end(1, safe`concierge: the command failed on ${asItIs(COMPUTER)}: ${kept ? kept.there : asItIs(withoutPaths(reason, folders))}`);
        })
        .then(() => {
          job.finished = true;
          jobs.delete(id);
          running.delete(over);
        });
      running.add(over);
    }
  }

  function lost(link: Link, { why, code, said = why }: Over) {
    const { name } = link.computer;
    if (link.taken) {
      link.taken = false;
      link.next = clock.now() + AWAY;
      link.delay = FIRST_DELAY;
    } else if (code === 127) say(safe`concierge was not found on ${name}: put "command" into its entry in config.json`);
    else if (said.includes('no command "listen"')) say(safe`update concierge on ${name}: it does not know "listen"`);
    else say(safe`the connection to ${name} ended: ${safeText(firstLine(why))}`);
    drop(link);
  }

  function step(link: Link) {
    const now = clock.now();
    if (!link.line) {
      if (now < link.next) return;
      link.line = wire.reach(link.computer);
      link.got = heard(link.line);
      link.last = now;
      link.beat = now + BEAT;
      link.next = now + link.delay;
      link.delay = Math.min(MOST_DELAY, link.delay * 2);
    }
    for (const message of link.got!.came.splice(0)) {
      link.last = now;
      take(link, message);
    }
    if (link.got!.over) return lost(link, link.got!.over);
    if (now - link.last >= SILENT) return lost(link, { why: 'nothing came for half a minute', code: null });
    if (now >= link.beat) {
      link.line.send({ t: 'alive' });
      link.beat = now + BEAT;
    }
  }

  const news = () => !!at.stopping || [...links.values()].some((one) => one.got?.news());
  while (!at.stopping) {
    // A computer that slept holds lines that nobody listens to any more.
    if (clock.now() - tick >= SILENT) for (const link of links.values()) if (link.line) lost(link, { why: 'this computer slept', code: null });
    tick = clock.now();
    await settings();
    for (const [name, link] of links) {
      const now = computers.find((one) => one.name === name);
      if (now && now.ssh === link.computer.ssh && now.command === link.computer.command) link.computer = now;
      else { drop(link); links.delete(name); }
    }
    for (const computer of computers) {
      if (!links.has(computer.name)) links.set(computer.name, { computer, line: null, got: null, ready: false, last: 0, beat: 0, next: 0, delay: FIRST_DELAY, jobs: new Map(), taken: false, toldTaken: false });
    }
    for (const link of links.values()) step(link);
    const connected = [...links.values()].filter((one) => one.ready).map((one) => one.computer.name);
    // With no computer named, `status` asks for no note.
    if (computers.length && JSON.stringify(connected) !== written) {
      await program.note(connected);
      written = JSON.stringify(connected);
    }
    await Promise.race([clock.wait(news, clock.now() + TICK), broke, ...running]);
  }
  for (const link of links.values()) drop(link);
  await Promise.all(running);
  await other;
  return done();
}
