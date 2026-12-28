import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { makePace } from '../../../sim/pace.ts';
import { makeComputer } from '../../../sim/ports/computer.ts';
import { simulatedScheduleMemory } from '../../../sim/ports/schedules/memory.ts';
import { village } from '../../../sim/worlds/village.ts';
import { diskScheduleMemory } from '../../../src/schedules/adapters/memory/disk.ts';
import type { Memory } from '../../../src/schedules/ports/memory.ts';
import { scratch } from '../../driver/real.ts';

function contract(side: string, make: (t: TestContext) => Memory[]) {
  test(`${side} memory: what one command writes another reads, and two changes at once are both kept`, async (t) => {
    const [one, other] = make(t) as [Memory, Memory];
    assert.equal(await one.read(), null);
    await Promise.all([one.change((text) => `${text ?? ''}a`), other.change((text) => `${text ?? ''}b`)]);
    assert.deepEqual([...(await other.read())!].sort(), ['a', 'b']);
    assert.equal(await one.aside((text) => text.length > 9), null);
    assert.match((await one.aside((text) => text.length === 2))!, /state\.json\.broken/);
    assert.equal(await other.read(), null);
    assert.equal(await one.aside(() => true), null);
  });
}

contract('simulated', () => {
  const computer = makeComputer({ pace: makePace(), site: village.site, origin: village.origin, elsewhere: village.elsewhere, sibling: village.sibling, now: 0 });
  return [simulatedScheduleMemory(computer, 1), simulatedScheduleMemory(computer, 2)];
});
contract('real', (t) => {
  const home = scratch(t);
  return [diskScheduleMemory(home), diskScheduleMemory(home)];
});
