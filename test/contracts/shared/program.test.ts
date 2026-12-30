import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { makePace } from '../../../sim/pace.ts';
import { makeComputer } from '../../../sim/ports/computer.ts';
import { simulatedProgram } from '../../../sim/ports/shared/program.ts';
import { village } from '../../../sim/worlds/village.ts';
import { localProgram } from '../../../src/shared/adapters/program/local.ts';
import type { Program } from '../../../src/shared/ports/program.ts';
import { systemClock } from '../../../src/shared/adapters/clock/system.ts';
import { carriedNames, got, lives, marked, scratch } from '../../driver/real.ts';

type Side = { program: Program; other: Program; write(config: string): void; exists(path: string): boolean; environment?(): Record<string, string>; servingDies(): void };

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
  test(`${side} program: the note of serve holds while it lives, and what was last heard stays`, async (t) => {
    const { program, other, servingDies } = make(t);
    assert.equal(await other.noted(), null);
    assert.equal(await other.lastHeard(), null);
    const noted = { connected: ['attic'], off: ['cellar'], needsThere: ['shed'] };
    await program.note(noted);
    assert.deepEqual(await other.noted(), noted);
    await program.note({ connected: [], off: [], needsThere: [] });
    assert.deepEqual(await other.noted(), { connected: [], off: [], needsThere: [] });
    servingDies();
    assert.equal(await other.noted(), null);
    await other.hear('laptop', 5);
    await other.hear('laptop', 7);
    await other.clean();
    assert.deepEqual(await other.lastHeard(), { name: 'laptop', at: 7 });
  });
  test(`${side} program: a command is started with its words, is heard line by line, leaves its files, and is ended by the next serve`, async (t) => {
    const { program, other, environment } = make(t);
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
    if (environment) assert.deepEqual(got(environment()), [...carriedNames, 'CONCIERGE_BROWSERS', 'CONCIERGE_HOME'].sort());
    assert.deepEqual(await other.left(), []);
    assert.deepEqual(heard.filter((line) => line.startsWith('out')), ['out two words,--flag=$(x)', 'out waits']);
    assert.ok(heard.includes('err stopping'));
    assert.deepEqual((await folder.files()).map(({ name, data }) => [name, new TextDecoder().decode(data)]), [['made.txt', 'made\n']]);
  });
}

function told(side: string, make: (t: TestContext) => { program: Program; command: string[] }) {
  test(`${side} program: a command of the person is started with its words and says how it ended`, async (t) => {
    const { program, command } = make(t);
    assert.equal(await program.tell(command), 0);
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
    servingDies: () => computer.kill(1),
  };
});

/** Stands for the shipped program. */
const STAND_IN = `import { writeFileSync } from 'node:fs';
const [out, ...words] = process.argv.slice(2);
writeFileSync(out + '/made.txt', 'made\\n');
writeFileSync(process.argv[1] + '.env', JSON.stringify(process.env));
process.on('SIGTERM', () => process.stderr.write('stopping\\n'));
process.stdout.write(words.join(',') + '\\nwaits\\n');
process.stdin.resume();
process.on('beforeExit', () => {});
`;

told('simulated', () => ({ program: simulatedProgram(makeComputer({ pace: makePace(), site: village.site, origin: village.origin, elsewhere: village.elsewhere, sibling: village.sibling, now: 0 }), 1), command: ['alarm', 'one'] }));
told('real', (t) => {
  const home = scratch(t);
  const marks = ['AGENT_SESSION_ID', 'AGENT_THREAD_ID', 'AI_AGENT', 'LC_AGENT_MARK'];
  const env = { ...marked, XDG_SESSION_ID: '1', ...Object.fromEntries(marks.map((name) => [name, 'mark'])) };
  // It ends with 0 only with its words whole, the person's own names there and no mark of a session.
  const check = `const e = process.env; process.exit(process.argv[1] === 'two words' && e.API_TOKEN === 'mark' && e.XDG_SESSION_ID === '1' && !${JSON.stringify(marks)}.some((name) => name in e) ? 0 : 1)`;
  return { program: localProgram({ home, user: home, env, command: [process.execPath], clock: systemClock(10), startOf: () => null }), command: [process.execPath, '-e', check, 'two words'] };
});

contract('real', (t) => {
  const home = scratch(t);
  const stand = join(home, 'stand-in.mjs');
  writeFileSync(stand, STAND_IN);
  // The real moment of a start is the queue's contract; here only that a process is the same one, without starting `ps`.
  const startOf = (pid: number) => (lives(pid) ? 'then' : null);
  const make = () => localProgram({ home, user: home, env: marked, command: [process.execPath, stand], clock: systemClock(10), startOf });
  return {
    program: make(),
    other: make(),
    write(config) {
      mkdirSync(join(home, 'config'), { recursive: true });
      writeFileSync(join(home, 'config', 'config.json'), config);
    },
    exists: existsSync,
    servingDies() {
      const file = join(home, 'data', 'local', 'far', 'serve.json');
      writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')) as object, pid: 2 ** 30 }));
    },
    environment: () => JSON.parse(readFileSync(`${stand}.env`, 'utf8')) as Record<string, string>,
  };
});
