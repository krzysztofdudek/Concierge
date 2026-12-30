// Two made-up computers on one net: the laptop with the browser, and the attic where the agents work. After every move
// what must hold between them is checked, beside what must hold on each.
import { chanceOf } from './days.ts';
import { makeNet } from './ports/far/wire.ts';
import { openWorld, type Command, type Move, type World, type WorldDescription } from './world.ts';

export type Two = Awaited<ReturnType<typeof openTwo>>;

export type TwoMove =
  | { attic: Move }
  | { laptop: Move }
  | { line: 'cut' | 'silent' | 'back' }
  /** The attic is switched off or on. Going down, its `there` still says yes for twenty seconds. */
  | { power: 'off' | 'going' | 'on' }
  | { lid: 'shut' | 'open' }
  | { later: number };

/** What only the profile that is not in the list holds. */
const NOT_LISTED = 'only-for-home';

export const GOING_MS = 20_000;

export async function openTwo(description: WorldDescription, { may = ['garden'], profiles = ['garden', 'home'], there = false, starts = false } = {}) {
  const net = makeNet();
  const laptop = await openWorld({ description, net, profiles });
  const attic = await openWorld({ description, net, profiles: [] });
  laptop.computer.called = 'laptop';
  attic.computer.called = 'attic';
  laptop.computer.config = { computers: { attic: { ssh: 'attic', profiles: may, ...(there ? { there: ['runs', 'attic'] } : {}) } }, profiles: { home: { scripts: '/made-up/home-scripts' } } };
  attic.computer.config = { browser: 'elsewhere' };
  attic.takesSsh('attic');
  const host = net.hosts.get('attic')!;
  host.starts = starts;
  const journal: TwoMove[] = [];

  /** Says its tag and saves it, so that an answer shows whose it is. */
  laptop.learn('mark', async (tools) => {
    const { args, save, log } = tools as unknown as { args: { tag: string }; save(name: string, data: unknown): Promise<unknown>; log(text: string): void };
    log(args.tag);
    await save('tag.txt', args.tag);
    log(args.tag);
  });
  laptop.learn(NOT_LISTED, () => {}, { folder: '/made-up/home-scripts', about: `Does: ${NOT_LISTED}` });

  const tagsIn = (text: string) => new Set(text.match(/tag-\d+-end/g));
  const tagOf = (command: Command) => command.argv.find((word) => word.startsWith('--tag='))?.slice(6) ?? null;

  function broken(): string[] {
    const found: string[] = net.woken.map((one) => `somebody connected to a computer that was off: ${one}`);
    for (const one of attic.commands) {
      const tag = tagOf(one);
      const out = one.argv[one.argv.indexOf('--out') + 1];
      const files = one.argv.includes('--out') && out ? Object.values(attic.files(out)).join('') : '';
      for (const other of tagsIn(one.out + one.err + files)) if (other !== tag) found.push(`"${one.argv.join(' ')}" got what belongs to ${other}`);
      if ((one.out + one.err + files).includes(NOT_LISTED) && !one.argv.includes(NOT_LISTED)) found.push(`something of a profile that is not in the list went over, to "${one.argv.join(' ')}"`);
      if (tag && laptop.commands.filter((each) => each.argv.includes(`--tag=${tag}`)).length > 1) found.push(`${tag} was asked twice`);
    }
    const serves = laptop.commands.some((one) => one.argv[0] === 'serve' && one.code === null && !laptop.computer.dead.has(one.pid));
    if (serves && !laptop.computer.asleep) {
      for (const path of laptop.computer.results.keys()) {
        if (!path.includes('/data/local/far/')) continue;
        const runs = laptop.commands.some((one) => one.code === null && one.argv.includes(`--out=${path}`));
        // A folder that is just being made or removed stands behind a held operation.
        if (!runs && !held.size) found.push(`a folder of results stays on the computer with the browser: ${path}`);
      }
    }
    return found;
  }
  const held = new Set<string>();

  function check() {
    laptop.check();
    attic.check();
    const found = broken();
    if (found.length) throw new Error(`${found[0]}, after move ${journal.length}: ${JSON.stringify(journal.at(-1))}`);
  }

  async function move(one: TwoMove): Promise<void> {
    journal.push(one);
    if ('attic' in one) await attic.move(one.attic);
    else if ('laptop' in one) {
      if ('hold' in one.laptop) held.add(one.laptop.hold);
      if ('release' in one.laptop) held.delete(one.laptop.release);
      await laptop.move(one.laptop);
    } else if ('power' in one) {
      host.off = one.power !== 'on';
      host.answersUntil = one.power === 'going' ? laptop.computer.now + GOING_MS : 0;
      // Nothing on it goes on, and its lines end.
      if (host.off) {
        for (const [at, command] of attic.commands.entries()) if (command.code === null && !attic.computer.dead.has(command.pid)) await attic.move({ kill: at });
      }
      await laptop.move({ later: 0 });
    } else if ('line' in one) {
      if (one.line === 'cut') net.cut();
      else net.silent = one.line === 'silent';
      await laptop.move({ later: 0 });
      await attic.move({ later: 0 });
    } else {
      if ('lid' in one) {
        if (one.lid === 'shut') laptop.computer.asleep = true;
        else laptop.computer.wake();
      }
      const ms = 'later' in one ? one.later : 0;
      await laptop.move({ later: ms });
      await attic.move({ later: ms });
    }
    check();
  }

  return {
    net,
    laptop,
    attic,
    journal,
    move,
    check,
    later: (ms: number) => move({ later: ms }),
    /** `serve` on the laptop, connected. */
    async serve() {
      const serving = await laptop.start('serve');
      // With a `there` the second answer comes half a minute after the first, second by second: a longer step is a sleep.
      if (there) for (let i = 0; i < 30; i++) await laptop.move({ later: 1000 });
      await serving.says(/connected to attic/);
      return serving;
    },
    /** A command of the attic from its start to its end. */
    async run(...argv: string[]) {
      const started = await attic.start(...argv);
      await started.done;
      check();
      return started;
    },
  };
}

const ASKS = (origin: string, n: number): string[][] => {
  const own = [`--tag=tag-${n}-end`, '--out', `/made-up/asked/${n}`];
  return [
    ['run', 'garden', 'mark', ...own],
    ['run', 'garden', 'mark', ...own],
    ['run', 'garden', 'mark', '--wait', '1', ...own],
    ['look', 'garden', `${origin}/`, '--out', `/made-up/asked/${n}`],
    ['run', 'home', NOT_LISTED],
    ['run', 'garden', NOT_LISTED],
    ['scripts', 'home'],
    ['scripts', 'garden'],
    ['status'],
  ];
};

/** `switched` says that the attic is switched off and on during the day. */
export async function madeUpDayOfTwo(two: Two, origin: string, seed: number, moves = 40, { switched = false } = {}): Promise<void> {
  const chance = chanceOf(seed);
  const one = <T>(from: readonly T[]): T => from[chance(from.length)] as T;
  const { laptop, attic } = two;
  const alive = (world: World, verb?: string) => world.commands.flatMap((command, at) => (command.code === null && !world.computer.dead.has(command.pid) && (!verb || command.argv[0] === verb) ? [at] : []));
  const held: string[] = [];
  const serving = () => alive(laptop, 'serve');
  let off = false;
  await two.move({ laptop: { command: ['serve'] } });
  for (let step = 0; step < moves; step++) {
    const what = chance(switched ? 24 : 20);
    const asking = alive(attic).filter((at) => attic.commands[at]!.argv[0] !== 'listen');
    if (what >= 20) {
      const power: 'on' | 'off' | 'going' = off ? 'on' : one(['off', 'going'] as const);
      off = power !== 'on';
      await two.move({ power });
    } else if (what === 0 && asking.length) await two.move({ attic: { stop: one(asking) } });
    else if (what === 1 && asking.length) await two.move({ attic: { kill: one(asking) } });
    else if (what === 2) await two.move({ line: 'cut' });
    else if (what === 3) await two.move({ line: one(['silent', 'back'] as const) });
    else if (what === 4) await two.move({ lid: laptop.computer.asleep ? 'open' : 'shut' });
    else if (what === 5) await two.move({ later: one([1000, 20_000, 40_000, 120_000]) });
    else if (what === 6 && serving().length && !laptop.computer.asleep) await two.move({ laptop: chance(2) ? { stop: serving()[0]! } : { kill: serving()[0]! } });
    else if (what === 7 && !serving().length && !laptop.computer.asleep) await two.move({ laptop: { command: ['serve'] } });
    else if (what === 8 && !held.length) { held.push(one(['write', 'folder'])); await two.move({ laptop: { hold: held[0]! } }); }
    else if (what === 9 && held.length) await two.move({ laptop: { release: held.pop()! } });
    else if (!off) await two.move({ attic: { command: one(ASKS(origin, step)) } });
  }
  // The day ends: everything is well again, and time passes until nobody waits any more.
  if (held.length) await two.move({ laptop: { release: held.pop()! } });
  if (laptop.computer.asleep) await two.move({ lid: 'open' });
  await two.move({ line: 'back' });
  await two.later(GOING_MS);
  if (off) await two.move({ power: 'on' });
  if (!serving().length) await two.move({ laptop: { command: ['serve'] } });
  const left = () => alive(attic).map((at) => attic.commands[at]!).filter((command) => command.argv[0] !== 'listen');
  for (let turn = 0; turn < 100 && left().length; turn++) {
    await two.later(turn < 50 ? 16_000 : 5 * 60_000);
    while (await laptop.wake());
  }
  if (left().length) throw new Error(`these commands never ended: ${left().map((command) => command.argv.join(' ')).join('; ')}`);
  // And the next command gets through.
  const next = await two.attic.start('run', 'garden', 'mark', '--tag=tag-999-end', '--out', '/made-up/asked/999');
  // A line that is made again waits a moment first.
  for (let turn = 0; turn < 10 && next.code === null; turn++) await two.later(16_000);
  if (next.code !== 0) throw new Error(`the next command ended ${next.code}: ${next.err}`);
}
