import assert from 'node:assert/strict';
import test from 'node:test';
import { makePace } from '../../../sim/pace.ts';
import { makeComputer } from '../../../sim/ports/computer.ts';
import { simulatedClock } from '../../../sim/ports/shared/clock.ts';
import { village } from '../../../sim/worlds/village.ts';
import { systemClock } from '../../../src/shared/adapters/clock/system.ts';
import type { Clock } from '../../../src/shared/ports/clock.ts';

function contract(side: string, make: () => { clock: Clock; happens(): void }) {
  test(`${side} clock: a wait ends when its condition holds, which is asked again`, async () => {
    const { clock, happens } = make();
    let asked = 0;
    assert.equal(await clock.wait(async () => { if (++asked === 2) return true; queueMicrotask(happens); return false; }, clock.now() + 60_000), true);
    assert.equal(asked, 2);
  });
  test(`${side} clock: a wait whose limit has passed ends without the condition`, async () => {
    const { clock } = make();
    assert.equal(await clock.wait(() => false, clock.now()), false);
  });
}

contract('simulated', () => {
  const computer = makeComputer({ pace: makePace(), site: village.site, origin: village.origin, elsewhere: village.elsewhere, sibling: village.sibling, now: 0 });
  return { clock: simulatedClock(computer, 1), happens: () => computer.touch() };
});
contract('real', () => ({ clock: systemClock(1), happens: () => {} }));
