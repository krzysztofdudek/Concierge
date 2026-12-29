import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { makePace } from '../../../sim/pace.ts';
import { makeComputer } from '../../../sim/ports/computer.ts';
import { simulatedResults } from '../../../sim/ports/shared/results.ts';
import { village } from '../../../sim/worlds/village.ts';
import { diskResults } from '../../../src/shared/adapters/results/disk.ts';
import { systemClock } from '../../../src/shared/adapters/clock/system.ts';
import { asItIs } from '../../../src/shared/domain/secrets.ts';
import type { Results } from '../../../src/shared/ports/results.ts';
import { scratch } from '../../driver/real.ts';

type Side = { results: Results; read(file: string): Promise<string>; named: string };

function contract(side: string, make: (t: TestContext) => Side) {
  test(`${side} results: a file that is written lies in the folder of its run`, async (t) => {
    const { results, read, named } = make(t);
    const folder = await results.folder('look a.example');
    const file = await folder.write('page.txt', asItIs('text'));
    assert.equal(file, join(folder.path, 'page.txt'));
    assert.equal(await read(file), 'text');
    assert.match(folder.path, /look-a\.example$|look a\.example$/);
    assert.equal((await results.folder('x', named)).path, named);
    assert.deepEqual(await folder.names(), ['page.txt']);
    assert.deepEqual([await folder.read('page.txt'), await folder.read('none')], ['text', null]);
    const empty = await results.folder('empty');
    await empty.write('result.json', asItIs('{}'));
    await empty.remove();
    await assert.rejects(read(join(empty.path, 'result.json')).then((text) => { if (text === 'undefined') throw new Error('gone'); }));
  });
  test(`${side} results: what a folder wrote is taken back, and nothing else that lies in it`, async (t) => {
    const { results, named } = make(t);
    await (await results.folder('x', named)).write('before.txt', asItIs('mine'));
    const folder = await results.folder('x', named);
    await folder.write('page.txt', asItIs('text'));
    await folder.takeBack();
    assert.deepEqual(await folder.names(), ['before.txt']);
    await folder.write('result.json', asItIs('{}'));
    assert.deepEqual(await folder.names(), ['before.txt', 'result.json']);
  });
  test(`${side} results: two runs of the same name in the same second get a folder each`, async (t) => {
    const { results } = make(t);
    const paths = [];
    for (let run = 0; run < 3; run++) paths.push((await results.folder('look a.example')).path);
    assert.equal(new Set(paths).size, 3, paths.join('\n'));
  });
  test(`${side} results: a name never leads out of the folder`, async (t) => {
    const folder = await make(t).results.folder('x');
    for (const name of ['../out', 'a/b', '..', '']) await assert.rejects(folder.write(name, asItIs('no')), { name: 'Fault' }, name);
  });
}

contract('simulated', () => {
  const computer = makeComputer({ pace: makePace(), site: village.site, origin: village.origin, elsewhere: village.elsewhere, sibling: village.sibling, now: 0 });
  return {
    results: simulatedResults(computer, 1),
    named: '/made-up/named',
    read: async (file) => String(computer.results.get(file.slice(0, file.lastIndexOf('/')))?.get(file.slice(file.lastIndexOf('/') + 1))),
  };
});
contract('real', (t) => {
  const home = scratch(t);
  // A clock that stands still: every run is in the same second.
  return { results: diskResults(home, { ...systemClock(), now: () => 0 }), named: join(home, 'named'), read: (file) => readFile(file, 'utf8') };
});

test('real results: a file is written aside and renamed, so that there is never half of it', async (t) => {
  const folder = await diskResults(scratch(t), systemClock()).folder('x');
  const file = await folder.write('result.json', asItIs('one'));
  const first = statSync(file).ino;
  await folder.write('result.json', asItIs('two'));
  assert.notEqual(statSync(file).ino, first);
  assert.deepEqual(await folder.names(), ['result.json']);
});
