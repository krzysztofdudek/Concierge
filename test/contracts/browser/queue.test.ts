import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { makePace } from '../../../sim/pace.ts';
import { simulatedQueue } from '../../../sim/ports/browser/queue.ts';
import { makeComputer } from '../../../sim/ports/computer.ts';
import { village } from '../../../sim/worlds/village.ts';
import { diskQueue } from '../../../src/browser/adapters/queue/disk.ts';
import type { Queue } from '../../../src/browser/ports/queue.ts';
import { systemClock } from '../../../src/shared/adapters/clock/system.ts';
import { program, scratch } from '../../driver/real.ts';
import saved from '../../saved-worlds/0.1.0/ticket.json' with { type: 'json' };

/** A queue of this process, and another process that holds the turn and then is killed. */
type Side = { queue: Queue; holderThatDies(): Promise<() => Promise<void>>; leftover(ticket: unknown): void };

function contract(side: string, make: (t: TestContext) => Side) {
  test(`${side} queue: the oldest is first, takes the turn and gives it back to the next`, async (t) => {
    const { queue } = make(t);
    const first = await queue.join('p', 'one', false);
    const second = await queue.join('p', 'two', true);
    assert.equal((await second.state()).first, false);
    assert.equal(await first.hold(), true);
    const waits = await second.state();
    assert.deepEqual([waits.held, waits.ahead?.what], [true, 'one']);
    assert.deepEqual((await first.others()).map((one) => [one.what, one.tabs]), [['two', true]]);
    assert.equal(await second.hold(), false);
    assert.equal((await queue.look('p')).holder?.what, 'one');
    await first.leave();
    assert.deepEqual([(await second.state()).first, await second.hold()], [true, true]);
    await second.leave();
    assert.deepEqual(await queue.look('p'), { holder: null, waiting: [] });
  });
  test(`${side} queue: a holder that died is gone, and the next takes the turn`, async (t) => {
    const { queue, holderThatDies } = make(t);
    const kill = await holderThatDies();
    const next = await queue.join('p', 'next', false);
    assert.equal((await next.state()).held, true);
    await kill();
    assert.deepEqual([(await next.state()).first, await next.hold()], [true, true]);
  });
  test(`${side} queue: a command knows itself, and that it is there`, async (t) => {
    const { queue } = make(t);
    const self = await queue.self();
    assert.equal(await queue.lives(self), true);
    assert.equal(await queue.lives({ pid: 2 ** 30 }), false);
  });
  test(`${side} queue: a ticket that version 0.1.0 left, of a process that is gone, holds nobody up`, async (t) => {
    const { queue, leftover } = make(t);
    leftover(saved);
    const mine = await queue.join('p', 'next', false);
    assert.deepEqual([(await mine.state()).first, await mine.hold()], [true, true]);
  });
  test(`${side} queue: a place in a queue that was deleted is gone, takes no turn and frees nobody else's`, async (t) => {
    const { queue } = make(t);
    const holder = await queue.join('p', 'forget', false);
    await holder.hold();
    const behind = await queue.join('p', 'look', false);
    assert.equal((await behind.state()).gone, false);
    await queue.drop('p');
    assert.deepEqual([(await behind.state()).gone, await behind.hold()], [true, false]);
    const newcomer = await queue.join('p', 'new', false);
    assert.equal(await newcomer.hold(), true);
    await holder.leave();
    await behind.leave();
    assert.equal((await queue.look('p')).holder?.what, 'new');
  });
}

contract('simulated', () => {
  const computer = makeComputer({ pace: makePace(), site: village.site, origin: village.origin, elsewhere: village.elsewhere, sibling: village.sibling, now: 0 });
  return {
    queue: simulatedQueue(computer, 1),
    async holderThatDies() {
      const other = await simulatedQueue(computer, 2).join('p', 'dead', false);
      await other.hold();
      return async () => computer.kill(2);
    },
    leftover(ticket) {
      computer.queues.set('p', [{ ...(ticket as { pid: number; what: string; since: number }), id: 9 }]);
      computer.kill((ticket as { pid: number }).pid);
    },
  };
});

const ticketDir = (home: string) => {
  const dir = join(home, 'data', 'local', 'turns', 'p');
  mkdirSync(dir, { recursive: true });
  return dir;
};
const leave = (home: string, ticket: unknown) => {
  writeFileSync(join(ticketDir(home), '000000000000001-000000-1.ticket'), JSON.stringify(ticket));
  writeFileSync(join(ticketDir(home), 'held'), JSON.stringify(ticket));
};
const adapter = new URL('../../../src/browser/adapters/queue/disk.ts', import.meta.url).href;
const clockAdapter = new URL('../../../src/shared/adapters/clock/system.ts', import.meta.url).href;
const HOLDS = `const [home] = process.argv.slice(1);
const { diskQueue } = await import(${JSON.stringify(adapter)});
const { systemClock } = await import(${JSON.stringify(clockAdapter)});
const place = await diskQueue(home, systemClock()).join('p', 'dead', false);
await place.hold();
console.log('holds');
process.stdin.resume();`;

contract('real', (t) => {
  const home = scratch(t);
  return {
    queue: diskQueue(home, systemClock()),
    async holderThatDies() {
      const other = program(['--input-type=module', '-e', HOLDS, home]);
      await other.says(/holds/);
      return async () => { other.kill('SIGKILL'); await other.done; };
    },
    leftover: (ticket) => leave(home, ticket),
  };
});

test('real queue: a ticket whose process number now belongs to another program holds nobody up', async (t) => {
  const home = scratch(t);
  const other = program(['-e', 'process.stdin.resume()']);
  t.after(() => other.kill());
  leave(home, { pid: other.pid, start: 'before the restart', what: 'gone', since: 1 });
  const mine = await diskQueue(home, systemClock()).join('p', 'next', false);
  assert.equal(await mine.hold(), true);
});

test('real queue: who saw a dead holder does not take the turn from the one who came in meanwhile', async (t) => {
  const home = scratch(t);
  const held = join(ticketDir(home), 'held');
  writeFileSync(held, JSON.stringify({ pid: 2 ** 30, what: 'dead', since: 1 }));
  const meanwhile = JSON.stringify({ pid: process.pid, what: 'quicker', since: 2 });
  const late = await diskQueue(home, systemClock(), { onDead: async () => writeFileSync(held, meanwhile) }).join('p', 'late', false);
  assert.equal(await late.hold(), false);
  assert.equal(readFileSync(held, 'utf8'), meanwhile);
});
