import assert from 'node:assert/strict';
import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { makePace } from '../../../sim/pace.ts';
import { simulatedAreas } from '../../../sim/ports/browser/areas.ts';
import { makeComputer } from '../../../sim/ports/computer.ts';
import { village } from '../../../sim/worlds/village.ts';
import { diskAreas } from '../../../src/browser/adapters/areas/disk.ts';
import type { Areas } from '../../../src/browser/ports/areas.ts';
import { scratch } from '../../driver/real.ts';

/** Cards by their path under the home of the person, and the `origin` of each repository by its folder there. */
type Held = { cards: Record<string, string>; origins?: Record<string, string> };
type Side = { areas: Areas; home: string };

const card = (name: string, recognise: object) => JSON.stringify({ area: 1, name, recognise });

function contract(side: string, make: (t: TestContext, held: Held) => Side) {
  const fitting = async (t: TestContext, held: Held, folder: string) => {
    const { areas, home } = make(t, held);
    const found = await areas.fitting(join(home, folder));
    return { names: found.names, unread: found.unread.map((path) => path.slice(home.length + 1)) };
  };

  test(`${side} areas: the longer folder wins, and two that fit alike are both named`, async (t) => {
    const cards = {
      '.oma/areas/a.json': card('Wide', { folders: ['~/work/**'] }),
      '.oma/areas/b.json': card('Narrow', { folders: ['~/work/Plot/*'] }),
      '.config/areas/c.json': card('Twin', { folders: ['~/twin/'] }),
      '.config/areas/d.json': card('Other Twin', { folders: ['~/twin'] }),
    };
    assert.deepEqual((await fitting(t, { cards }, 'work/plot/bed')).names, ['Narrow']);
    assert.deepEqual((await fitting(t, { cards }, 'work')).names, ['Wide']);
    assert.deepEqual((await fitting(t, { cards }, 'twin/x')).names, ['Other Twin', 'Twin']);
    assert.deepEqual((await fitting(t, { cards }, 'workshop')).names, []);
  });

  test(`${side} areas: the repository decides first, whatever way its address is written`, async (t) => {
    const cards = {
      '.oma/areas/a.json': card('Folder', { folders: ['~/src'] }),
      '.oma/areas/b.json': card('Repository', { repositories: ['git.example.com/Garden/*'] }),
    };
    for (const address of ['git@git.example.com:garden/plan.git', 'ssh://git@git.example.com:22/garden/plan', 'https://git.example.com/Garden/plan.git/']) {
      assert.deepEqual((await fitting(t, { cards, origins: { 'src/plan': address } }, 'src/plan/deep')).names, ['Repository'], address);
    }
    assert.deepEqual((await fitting(t, { cards, origins: { 'src/plan': 'https://git.example.com.test/garden/plan' } }, 'src/plan')).names, ['Folder']);
  });

  test(`${side} areas: what is no card is passed over, a card that cannot be read is named, one card in both folders counts once`, async (t) => {
    const cards = {
      '.oma/areas/a.json': card('Once', { folders: ['~/x'] }),
      '.config/areas/a.json': card('Once', { folders: ['~/x'] }),
      '.oma/areas/This computer.txt': 'shed',
      '.oma/areas/broken.json': '{ "area": ',
      '.config/areas/misspelt.json': card('Misspelt', { folder: ['~/x'] }),
    };
    assert.deepEqual(await fitting(t, { cards }, 'x'), { names: ['Once'], unread: ['.oma/areas/broken.json', '.config/areas/misspelt.json'] });
    assert.deepEqual(await fitting(t, { cards: {} }, 'x'), { names: [], unread: [] });
  });
}

contract('simulated', (_t, { cards, origins = {} }) => {
  const computer = makeComputer({ pace: makePace(), site: village.site, origin: village.origin, elsewhere: village.elsewhere, sibling: village.sibling, now: 0 });
  for (const [path, text] of Object.entries(cards)) computer.cards.set(`${computer.home}/${path}`, text);
  for (const [folder, address] of Object.entries(origins)) computer.origins.set(`${computer.home}/${folder}`, address);
  return { areas: simulatedAreas(computer, 1), home: computer.home };
});

function write(file: string, text: string) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}
const config = (address: string) => `[core]\n\tbare = false\n[remote "other"]\n\turl = https://elsewhere.example/x\n[remote "origin"]\n\turl = ${address}\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n`;

function real(t: TestContext, { cards, origins = {} }: Held): Side {
  const home = realpathSync(scratch(t));
  for (const [path, text] of Object.entries(cards)) write(join(home, path), text);
  for (const [folder, address] of Object.entries(origins)) write(join(home, folder, '.git', 'config'), config(address));
  return { areas: diskAreas(home), home };
}
contract('real', real);

test('real areas: a worktree has the origin of its repository, and a folder of a card may be a link', async (t) => {
  const { areas, home } = real(t, { cards: {
    '.oma/areas/a.json': card('Repository', { repositories: ['git.example.com/garden/plan'] }),
    '.oma/areas/b.json': card('Linked', { folders: ['~/shortcut'] }),
  }, origins: { main: 'git@git.example.com:garden/plan.git' } });
  write(join(home, 'main', '.git', 'worktrees', 'side', 'commondir'), '../..\n');
  write(join(home, 'side', '.git'), `gitdir: ${join(home, 'main', '.git', 'worktrees', 'side')}\n`);
  assert.deepEqual((await areas.fitting(join(home, 'side'))).names, ['Repository']);
  mkdirSync(join(home, 'far'));
  symlinkSync(join(home, 'far'), join(home, 'shortcut'));
  assert.deepEqual((await areas.fitting(join(home, 'far'))).names, ['Linked']);
});
