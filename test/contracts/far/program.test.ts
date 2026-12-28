import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { makePace } from '../../../sim/pace.ts';
import { makeComputer } from '../../../sim/ports/computer.ts';
import { simulatedProgram } from '../../../sim/ports/far/program.ts';
import { village } from '../../../sim/worlds/village.ts';
import { localProgram } from '../../../src/far/adapters/program/local.ts';
import type { Program } from '../../../src/far/ports/program.ts';
import { systemClock } from '../../../src/shared/adapters/clock/system.ts';
import { lives, scratch } from '../../driver/real.ts';

type Side = { program: Program; other: Program; write(config: string): void; exists(path: string): boolean };

function contract(side: string, make: (t: TestContext) => Side) {
  test(`${side} program: the settings are read as they are now, and a broken file is told`, async (t) => {
    const { program, write } = make(t);
    assert.deepEqual(await program.settings(), { config: null });
    write('{"language":"pl"}');
    assert.deepEqual(await program.settings(), { config: { language: 'pl' } });
    write('{"language":');
    const broken = await program.settings();
    assert.ok('broken' in broken && /config\.json/.test(broken.broken));
  });
  test(`${side} program: one serve at a time, and the folders of an earlier one go`, async (t) => {
    const { program, other, exists } = make(t);
    assert.equal(await program.claim(), true);
    assert.equal(await other.claim(), false);
    const [first, second] = [await program.scratch(), await program.scratch()];
    assert.notEqual(first.path, second.path);
    assert.deepEqual(await first.files(), []);
    await first.remove();
    assert.equal(exists(first.path), false);
    await program.clean();
    assert.equal(exists(second.path), false);
  });
  test(`${side} program: a command is started with its words, is heard line by line, leaves its files, and is ended by the next serve`, async (t) => {
    const { program, other } = make(t);
    const folder = await program.scratch();
    const heard: string[] = [];
    const waits = Promise.withResolvers<void>();
    const told = Promise.withResolvers<void>();
    const running = program.start([folder.path, 'two words', '--flag=$(x)'], (to, line) => {
      heard.push(`${to} ${line}`);
      if (line === 'waits') waits.resolve();
      if (line === 'stopping') told.resolve();
    });
    await waits.promise;
    const [left, ...more] = await other.left();
    assert.equal(more.length, 0);
    left!.stop();
    await told.promise;
    left!.kill();
    assert.equal(await running.done, 143);
    await left!.done;
    assert.deepEqual(await other.left(), []);
    assert.deepEqual(heard.filter((line) => line.startsWith('out')), ['out two words,--flag=$(x)', 'out waits']);
    assert.ok(heard.includes('err stopping'));
    assert.deepEqual((await folder.files()).map(({ name, data }) => [name, new TextDecoder().decode(data)]), [['made.txt', 'made\n']]);
  });
}

contract('simulated', () => {
  const computer = makeComputer({ pace: makePace(), site: village.site, origin: village.origin, elsewhere: village.elsewhere, sibling: village.sibling, now: 0 });
  computer.spawn = ([out = '', ...words], heard) => {
    const done = Promise.withResolvers<number>();
    computer.results.get(out)!.set('made.txt', 'made\n');
    queueMicrotask(() => { heard('out', words.join(',')); heard('out', 'waits'); });
    return { pid: 7, done: done.promise, stop: () => heard('err', 'stopping'), kill: () => done.resolve(143) };
  };
  return {
    program: simulatedProgram(computer, 1),
    other: simulatedProgram(computer, 2),
    write(config) {
      try { computer.config = JSON.parse(config); computer.broken = null; } catch {
        computer.broken = 'config.json is not valid JSON';
      }
    },
    exists: (path) => computer.results.has(path),
  };
});

/** Stands for the shipped program. */
const STAND_IN = `import { writeFileSync } from 'node:fs';
const [out, ...words] = process.argv.slice(2);
writeFileSync(out + '/made.txt', 'made\\n');
process.on('SIGTERM', () => process.stderr.write('stopping\\n'));
process.stdout.write(words.join(',') + '\\nwaits\\n');
process.stdin.resume();
process.on('beforeExit', () => {});
`;

contract('real', (t) => {
  const home = scratch(t);
  const stand = join(home, 'stand-in.mjs');
  writeFileSync(stand, STAND_IN);
  // The real moment of a start is the queue's contract; here only that a process is the same one, without starting `ps`.
  const startOf = (pid: number) => (lives(pid) ? 'then' : null);
  const make = () => localProgram({ home, user: home, command: [process.execPath, stand], clock: systemClock(10), startOf });
  return {
    program: make(),
    other: make(),
    write(config) {
      mkdirSync(join(home, 'config'), { recursive: true });
      writeFileSync(join(home, 'config', 'config.json'), config);
    },
    exists: existsSync,
  };
});
