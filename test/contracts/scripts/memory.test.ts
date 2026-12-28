import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { makePace } from '../../../sim/pace.ts';
import { makeComputer } from '../../../sim/ports/computer.ts';
import { simulatedMemory } from '../../../sim/ports/scripts/memory.ts';
import { village } from '../../../sim/worlds/village.ts';
import { diskMemory } from '../../../src/scripts/adapters/memory/disk.ts';
import type { Memory } from '../../../src/scripts/ports/memory.ts';
import { scratch } from '../../driver/real.ts';

function contract(side: string, make: (t: TestContext) => Memory) {
  test(`${side} memory: each profile and script keeps its own, until the profile is dropped`, async (t) => {
    const memory = make(t);
    assert.equal(await memory.read('home', '/a/tools', 'memory'), null);
    await memory.write('home', '/a/tools', 'memory', 'one');
    await memory.write('home', '/a/tools', 'memory', 'two');
    await memory.write('home', '/a/tools', 'headers', 'kept');
    await memory.write('home', '/b/tools', 'memory', 'other');
    await memory.write('garden', '/a/tools', 'memory', 'garden');
    const read = () => Promise.all([['home', '/a/tools', 'memory'], ['home', '/a/tools', 'headers'], ['home', '/b/tools', 'memory'], ['garden', '/a/tools', 'memory']]
      .map(([profile, script, part]) => memory.read(profile!, script!, part as 'memory')));
    assert.deepEqual(await read(), ['two', 'kept', 'other', 'garden']);
    await memory.forgetHeaders('garden');
    await memory.write('garden', '/a/tools', 'headers', 'kept');
    await memory.forgetHeaders('home');
    await memory.forgetHeaders('nobody');
    assert.deepEqual(await read(), ['two', null, 'other', 'garden']);
    assert.equal(await memory.read('garden', '/a/tools', 'headers'), 'kept');
    await memory.drop('home');
    assert.deepEqual(await read(), [null, null, null, 'garden']);
    await memory.drop('nobody');
  });
}

contract('simulated', () => simulatedMemory(makeComputer({ pace: makePace(), site: village.site, origin: village.origin, elsewhere: village.elsewhere, sibling: village.sibling, now: 0 }), 1));
contract('real', (t) => diskMemory(scratch(t)));

test('real memory: what is kept is closed to others', async (t) => {
  const home = scratch(t);
  await diskMemory(home).write('home', '/a/tools', 'headers', 'kept');
  assert.equal(statSync(join(home, 'data', 'local', 'memory', 'home')).mode & 0o077, 0);
});
