import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { makePace } from '../../../sim/pace.ts';
import { makeComputer } from '../../../sim/ports/computer.ts';
import { simulatedLibrary } from '../../../sim/ports/scripts/library.ts';
import { village } from '../../../sim/worlds/village.ts';
import { diskLibrary } from '../../../src/scripts/adapters/library/disk.ts';
import type { Library } from '../../../src/scripts/ports/library.ts';
import { scratch } from '../../driver/real.ts';

function contract(side: string, make: (t: TestContext) => Library) {
  test(`${side} library: lists the learned scripts with their About.md, and loads one to run`, async (t) => {
    const library = make(t);
    const { scripts } = await library.list(null);
    assert.deepEqual(scripts, [{ name: 'bare', about: null, writes: false }, { name: 'told', about: 'Does: tells.\n', writes: true }]);
    const loaded = await library.load('told', 'home');
    assert.ok('run' in loaded);
    assert.equal(await loaded.run({ word: 'yes' }), 'yes');
    assert.ok('missing' in await library.load('none', 'home'));
    const writing = await library.writer('told', 'home');
    assert.ok('writer' in writing);
    assert.equal(await writing.writer.plan({ word: 'plan' }), 'plan');
    assert.equal(await writing.writer.change({ word: 'change' }), 'change');
    assert.ok('missing' in await library.writer('bare', 'home'));
  });
  test(`${side} library: a profile with a folder of its own sees that one only, and the others never see it`, async (t) => {
    const library = make(t);
    const own = await library.list('apart');
    assert.deepEqual(own.scripts.map(({ name }) => name), ['mine']);
    assert.notEqual(own.folder, (await library.list('home')).folder);
    assert.ok('run' in await library.load('mine', 'apart'));
    assert.ok('missing' in await library.load('told', 'apart'));
    assert.ok('missing' in await library.load('mine', 'home'));
  });
}

contract('simulated', () => {
  const computer = makeComputer({ pace: makePace(), site: village.site, origin: village.origin, elsewhere: village.elsewhere, sibling: village.sibling, now: 0 });
  computer.scripts.set('told', { about: 'Does: tells.\n', run: ({ word }) => word, writer: { plan: ({ word }) => word, change: ({ word }) => word } });
  computer.scripts.set('bare', { about: null, run: () => {} });
  computer.config = { profiles: { apart: { scripts: '/made-up/apart' } } };
  computer.scriptFolders.set('/made-up/apart', new Map([['mine', { about: null, run: () => {} }]]));
  return simulatedLibrary(computer, 1);
});

function real(home: string) {
  for (const [name, about] of [['told', 'Does: tells.\n'], ['bare', null]] as const) {
    const folder = join(home, 'data', 'scripts', name);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'script.mjs'), 'export default ({ word }) => word;\n');
    if (about) writeFileSync(join(folder, 'About.md'), about);
  }
  writeFileSync(join(home, 'data', 'scripts', 'told', 'write.mjs'), 'export const plan = ({ word }) => word;\nexport const change = plan;\n');
  const apart = join(home, 'apart');
  mkdirSync(join(apart, 'mine'), { recursive: true });
  writeFileSync(join(apart, 'mine', 'script.mjs'), 'export default () => {};\n');
  mkdirSync(join(home, 'config'), { recursive: true });
  writeFileSync(join(home, 'config', 'config.json'), JSON.stringify({ profiles: { apart: { scripts: apart } } }));
  return diskLibrary(home);
}
contract('real', (t) => real(scratch(t)));

test('real library: a script that does not load is told, not thrown', async (t) => {
  const home = scratch(t);
  mkdirSync(join(home, 'data', 'scripts', 'broken'), { recursive: true });
  writeFileSync(join(home, 'data', 'scripts', 'broken', 'script.mjs'), 'export default (');
  assert.ok('broken' in await diskLibrary(home).load('broken', 'home'));
});

test('real library: a configuration that is not JSON is named with its path', async (t) => {
  const home = scratch(t);
  mkdirSync(join(home, 'config'));
  writeFileSync(join(home, 'config', 'config.json'), '{ "scripts": ');
  await assert.rejects(diskLibrary(home).list(null), { message: /config\/config\.json is not valid JSON/ });
});
