import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { makePace } from '../../../sim/pace.ts';
import { makeComputer } from '../../../sim/ports/computer.ts';
import { simulatedPlans } from '../../../sim/ports/scripts/plans.ts';
import { village } from '../../../sim/worlds/village.ts';
import { diskPlans } from '../../../src/scripts/adapters/plans/disk.ts';
import type { Plans } from '../../../src/scripts/ports/plans.ts';
import { scratch } from '../../driver/real.ts';

type Side = { plans: Plans; folder: string; put(name: string, text: string): void };

function contract(side: string, make: (t: TestContext) => Side) {
  test(`${side} plans: a plan is given back, and of two who use it at once one goes on`, async (t) => {
    const { plans, folder } = make(t);
    assert.equal(await plans.load(folder), null);
    assert.equal(await plans.save(folder, 'the plan'), true);
    assert.equal(await plans.save(folder, 'another'), false);
    assert.deepEqual(await plans.load(folder), { folder, text: 'the plan', used: false });
    assert.deepEqual((await Promise.all([plans.use(folder), plans.use(folder)])).sort(), [false, true]);
    assert.equal((await plans.load(folder))?.used, true);
  });
  test(`${side} plans: a file is read from the folder it is named in, with a hash that changes with it`, async (t) => {
    const { plans, folder, put } = make(t);
    assert.equal(await plans.file(folder, 'leaflet.txt'), null);
    put('leaflet.txt', 'one');
    const first = (await plans.file(folder, 'leaflet.txt'))!;
    assert.equal(first.path, join(folder, 'leaflet.txt'));
    assert.equal(new TextDecoder().decode(first.bytes), 'one');
    assert.match(first.sha256, /^[\da-f]{64}$/);
    put('leaflet.txt', 'two');
    assert.notEqual((await plans.file(folder, first.path))!.sha256, first.sha256);
  });
}

contract('simulated', () => {
  const computer = makeComputer({ pace: makePace(), site: village.site, origin: village.origin, elsewhere: village.elsewhere, sibling: village.sibling, now: 0 });
  return { plans: simulatedPlans(computer, 1), folder: '/made-up/plan', put: (name, text) => computer.files.set(`/made-up/plan/${name}`, text) };
});
contract('real', (t) => {
  const folder = scratch(t);
  return { plans: diskPlans(), folder, put: (name, text) => writeFileSync(join(folder, name), text) };
});
