// A made-up day from a seed: commands, the person, the site and accidents in any order. The checks after every move judge it.
import type { World } from './world.ts';

export function chanceOf(seed: number) {
  let state = seed % 2147483647 || 1;
  return (below: number) => (state = (state * 48271) % 2147483647) % below;
}

const COMMANDS = (origin: string): string[][] => [
  ['look', 'home', `${origin}/`],
  ['look', 'home', `${origin}/tool/ladder`, '--click', 'Delete'],
  ['look', 'home', `${origin}/search`, '--click', 'Search', '--reads', '/api/search', '--html'],
  ['look', 'home', `${origin}/files`, '--files'],
  ['requests', 'home', `${origin}/tools`],
  ['requests', 'home', `${origin}/search`, '--click', 'Search'],
  ['check', 'home', `${origin}/loans`, `${origin}/members`],
  ['sign-in', 'home', `${origin}/sign-in`],
  ['ask', 'home', `${origin}/tools`, `${origin}/api/tools?page=1`, '--like', '/api/tools'],
  ['ask', 'home', `${origin}/search`, `${origin}/api/twice`, '--click', 'Search'],
  ['look', 'home', `${origin}/nearby`, '--click', 'Sent on', '--asked-from-far', 'home'],
  ['look', 'home', `${origin}/quiet`, '--files', '--asked-from-far', 'home'],
  ['look', 'other', `${origin}/`, '--asked-from-far', 'home'],
  ['run', 'home', 'tools', '--asked-from-far', 'home', '--out', '/made-up/far'],
  ['run', 'home', 'tools'],
  ['run', 'home', 'long'],
  ['run', 'home', 'paced'],
  ['look', 'home', `${origin}/files`, '--files'],
  ['look', `${origin}/`],
  ['run', 'tools'],
  ['scripts'],
  ['turns', 'home'],
  ['close', 'home'],
  ['status'],
  ['forget', 'home'],
  ['forget', 'home', '--yes'],
  ['profiles', 'add', 'home'],
];
const HOLDS = ['set aside', 'erase', 'drop queue', 'drop settings', 'answer', 'open', 'start', 'spawn', 'end', 'write', 'join', 'hold', 'tab', 'click'];

type Tools = {
  page: { goto(address: string): Promise<unknown> };
  call(address: string, options?: { like?: string }): Promise<unknown>;
  step(): Promise<void>;
  save(name: string, data: unknown): Promise<unknown>;
};

/** What the person of the day has learned: one script that asks and saves, and one that lets others in between. */
export function learn(world: World, origin: string) {
  world.learn('tools', async (given) => {
    const { page, call, save } = given as unknown as Tools;
    await page.goto(`${origin}/tools`);
    await save('tools.json', await call('/api/tools?page=1', { like: '/api/tools' }).then(() => []));
  });
  world.learn('paced', async (given) => {
    const { page, call } = given as unknown as Tools;
    await page.goto(`${origin}/tools`);
    await Promise.all(['/api/twice', '/api/hours', '/api/unwell'].map((path) => call(path)));
  });
  world.learn('long', async (given) => {
    const { page, step, save } = given as unknown as Tools;
    for (const path of ['/', '/hours']) {
      await step();
      await page.goto(`${origin}${path}`);
    }
    save('done.json', true);
  });
}

export async function madeUpDay(world: World, origin: string, seed: number, moves = 25): Promise<void> {
  learn(world, origin);
  const chance = chanceOf(seed);
  const one = <T>(from: readonly T[]): T => from[chance(from.length)] as T;
  const held: string[] = [];
  for (let step = 0; step < moves; step++) {
    const alive = world.commands.flatMap((command, at) => (command.code === null && !world.computer.dead.has(command.pid) ? [at] : []));
    const what = chance(16);
    if (what === 0 && alive.length) await world.move({ kill: one(alive) });
    else if (what === 1 && alive.length) await world.move({ stop: one(alive) });
    else if (what === 2) { const operation = one(HOLDS); held.push(operation); await world.move({ hold: operation }); }
    else if (what === 3 && held.length) await world.move({ release: held.splice(chance(held.length), 1)[0]! });
    else if (what === 4) await world.move({ closeWindow: 'home' });
    else if (what === 5) await world.move({ signIn: 'home' });
    else if (what === 6) await world.move({ killBrowser: 'home' });
    else if (what === 7) await world.move({ signOutEverybody: true });
    else if (what === 8) await world.move({ later: one([200, 1000, 60_000]) });
    else if (what === 9) await world.wake();
    else await world.move({ command: one(COMMANDS(origin)) });
  }
  // The day ends: nothing stays held, and the person closes the window until every command that lives has ended.
  for (const operation of held) await world.move({ release: operation });
  for (let turn = 0; turn < world.commands.length + 1; turn++) {
    await world.move({ closeWindow: 'home' });
    for (let naps = 0; naps < 20 && await world.wake(); naps++);
  }
  const stuck = world.commands.filter((command) => command.code === null && !world.computer.dead.has(command.pid));
  if (stuck.length) throw new Error(`these commands never ended: ${stuck.map((command) => command.argv.join(' ')).join('; ')}`);
  // The next command closes what killed ones left.
  await world.run('profiles', 'add', 'home');
  await world.run('look', 'home', `${origin}/`);
  const left = world.browsers('home').flatMap((browser) => browser.tabs).filter((tab) => tab.of !== undefined && world.computer.dead.has(tab.of));
  if (left.length) throw new Error(`${left.length} tabs of commands that are gone stay open after the next one`);
}
