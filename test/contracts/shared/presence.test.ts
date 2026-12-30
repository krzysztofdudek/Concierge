import assert from 'node:assert/strict';
import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { makePace } from '../../../sim/pace.ts';
import { makeComputer } from '../../../sim/ports/computer.ts';
import { makeNet } from '../../../sim/ports/far/wire.ts';
import { simulatedPresence } from '../../../sim/ports/shared/presence.ts';
import { village } from '../../../sim/worlds/village.ts';
import { systemPresence } from '../../../src/shared/adapters/presence/system.ts';
import type { Presence } from '../../../src/shared/ports/presence.ts';
import { scratch } from '../../driver/real.ts';

/** What a side brings: computers by what is so of them, and the moment ten seconds have gone by. */
type Side = {
  presence: Presence;
  runs: string[]; stopped: string[]; hangs: string[]; unstartable: string[];
  plain: string; started: string;
  tenSeconds(): Promise<void>;
  questions(): number;
};

function contract(side: string, make: (t: TestContext) => Side) {
  test(`${side} presence: its command says whether a computer runs, and one that does not start says why`, async (t) => {
    const { presence, runs, stopped, unstartable } = make(t);
    assert.deepEqual(await presence.ask({ ssh: 'attic', there: runs }), { is: 'there' });
    assert.deepEqual(await presence.ask({ ssh: 'attic', there: stopped }), { is: 'gone' });
    const none = await presence.ask({ ssh: 'attic', there: unstartable });
    assert.equal(none.is, 'gone');
    assert.match(none.failed!, /ENOENT/);
  });
  test(`${side} presence: a command that does not come back counts as not there after ten seconds`, async (t) => {
    const { presence, hangs, tenSeconds } = make(t);
    const asked = presence.ask({ ssh: 'attic', there: hangs });
    await tenSeconds();
    assert.deepEqual(await asked, { is: 'gone' });
  });
  test(`${side} presence: without a command the way of ssh says whether a connection would start the computer`, async (t) => {
    const { presence, plain, started } = make(t);
    assert.deepEqual(await presence.ask({ ssh: plain, there: null }), { is: 'there' });
    assert.deepEqual(await presence.ask({ ssh: started, there: null }), { is: 'untold' });
  });
  test(`${side} presence: of two questions at once about one computer only one is asked`, async (t) => {
    const { presence, runs, questions } = make(t);
    await Promise.all([presence.ask({ ssh: 'attic', there: runs }), presence.ask({ ssh: 'loft', there: runs })]);
    assert.equal(questions(), 1);
  });
}

contract('simulated', () => {
  const computer = makeComputer({ pace: makePace(), site: village.site, origin: village.origin, elsewhere: village.elsewhere, sibling: village.sibling, now: 0 });
  const net = makeNet();
  const host = { computer, listen: () => null };
  net.hosts.set('attic', host);
  net.hosts.set('cellar', { ...host, off: true });
  net.hosts.set('shed', { ...host, hangs: true });
  net.hosts.set('loft', { ...host, starts: true });
  return {
    presence: simulatedPresence(computer, 1, net),
    runs: ['runs', 'attic'], stopped: ['runs', 'cellar'], hangs: ['runs', 'shed'], unstartable: ['no-such-program'],
    plain: 'attic', started: 'loft',
    async tenSeconds() {
      while (!computer.sleepers.size) await new Promise<void>((done) => computer.fellAsleep.add(done));
      computer.now += 10_000;
      computer.touch();
    },
    questions: () => net.asked.length,
  };
});

contract('real', (t) => {
  const home = scratch(t);
  const log = join(home, 'asked');
  writeFileSync(log, '');
  const node = (code: string) => [process.execPath, '-e', code];
  // Stands for `ssh -G`, which the tests never run: it prints what that would.
  const ssh = join(home, 'ssh');
  writeFileSync(ssh, `#!${process.execPath}
const host = process.argv.at(-1);
console.log('hostname 127.0.0.1');
console.log(host === 'loft' ? "proxycommand '/made-up/OrbStack.app/Contents/MacOS/OrbStack Helper' ssh-proxy-fdpass 501" : 'proxycommand ssh -W %h:%p orbstack-attic');
`);
  chmodSync(ssh, 0o700);
  let late = () => {};
  const clock = { now: () => 0, wait: (condition: () => boolean | Promise<boolean>) => new Promise<boolean>((done) => { late = () => done(false); void condition; }) };
  return {
    presence: systemPresence({ clock, env: process.env, ssh }),
    runs: node(`require('node:fs').appendFileSync(${JSON.stringify(log)}, 'x')`), stopped: node('process.exit(1)'), hangs: node(`require('node:net').createServer().listen(0)`), unstartable: [join(home, 'no-such-program')],
    plain: 'attic', started: 'loft',
    async tenSeconds() { late(); },
    questions: () => readFileSync(log, 'utf8').length,
  };
});

test('real presence: the command gets the short environment, and no mark of a session of an agent', async (t) => {
  const home = scratch(t);
  const presence = systemPresence({ clock: { now: () => 0, wait: () => new Promise<boolean>(() => {}) }, env: { PATH: process.env.PATH, CLAUDECODE: '1' } });
  const there = [process.execPath, '-e', `process.exit(process.env.CLAUDECODE ? 1 : 0)`];
  assert.deepEqual(await presence.ask({ ssh: home, there }), { is: 'there' });
});
