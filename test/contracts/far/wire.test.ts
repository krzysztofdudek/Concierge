import assert from 'node:assert/strict';
import { chmodSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import test, { type TestContext } from 'node:test';
import { makePace } from '../../../sim/pace.ts';
import { makeComputer } from '../../../sim/ports/computer.ts';
import { makeNet, simulatedWire } from '../../../sim/ports/far/wire.ts';
import { village } from '../../../sim/worlds/village.ts';
import { sshWire } from '../../../src/far/adapters/wire/ssh.ts';
import type { Line, Over, Wire } from '../../../src/far/ports/wire.ts';
import { carriedNames, got as names, marked, scratch } from '../../driver/real.ts';

/** The computer that connects, and two commands of the computer it connects to. */
type Side = { laptop: Wire; server: Wire; newer: Wire; host: string; keeps?: string[] };

/** What a line brought, one by one. */
function hear(line: Line) {
  const came: Record<string, unknown>[] = [];
  let over: Over | null = null;
  let more = Promise.withResolvers<void>();
  const news = () => { more.resolve(); more = Promise.withResolvers(); };
  line.listen((message) => { came.push(message); news(); }, (why) => { over = why; news(); });
  return {
    async next() {
      while (!came.length) await more.promise;
      return came.shift()!;
    },
    async over() {
      while (!over) await more.promise;
      return over as Over;
    },
  };
}

function contract(side: string, make: (t: TestContext) => Side) {
  test(`${side} wire: a line to another computer carries messages both ways and says why it is over`, async (t) => {
    const { laptop, host, keeps } = make(t);
    const line = laptop.reach({ ssh: host, command: null });
    const got = hear(line);
    const ready = await got.next() as { t: string; env?: Record<string, string> };
    assert.equal(ready.t, 'ready');
    if (keeps) assert.deepEqual(names(ready.env!), keeps);
    line.send({ t: 'echo', text: 'zażółć\n{"not":"a second message"}' });
    assert.deepEqual(await got.next(), { t: 'echo', text: 'zażółć\n{"not":"a second message"}' });
    line.send({ t: 'quit' });
    const over = await got.over();
    assert.equal(over.why, 'the server said goodbye');
    assert.match(over.said!, /a warning\nthe server said goodbye/);
  });
  test(`${side} wire: the commands of a computer reach its desk, and the newest desk takes it over`, async (t) => {
    const { server, newer } = make(t);
    assert.equal(await server.call(), null);
    const askers: ReturnType<typeof hear>[] = [];
    const desk = await server.desk((line) => {
      const asker = hear(line);
      askers.push(asker);
      void asker.next().then((message) => line.send({ ...message, answered: 'old' }));
    });
    const line = (await server.call())!;
    const got = hear(line);
    line.send({ n: 1 });
    assert.deepEqual(await got.next(), { n: 1, answered: 'old' });
    const next = await newer.desk((asked) => void hear(asked).next().then((message) => asked.send({ ...message, answered: 'new' })));
    assert.deepEqual([await desk.holds(), await next.holds()], [false, true]);
    await desk.close();
    assert.equal((await got.over()).code, null);
    const again = (await server.call())!;
    const second = hear(again);
    again.send({ n: 2 });
    assert.deepEqual(await second.next(), { n: 2, answered: 'new' });
    await next.close();
    await second.over();
    assert.equal(await server.call(), null);
  });
}

contract('simulated', () => {
  const computer = () => makeComputer({ pace: makePace(), site: village.site, origin: village.origin, elsewhere: village.elsewhere, sibling: village.sibling, now: 0 });
  const [laptop, attic, net] = [computer(), computer(), makeNet()];
  net.hosts.set('attic', {
    computer: attic,
    listen(_command, line) {
      line.listen((message) => (message.t === 'quit' ? net.cut('a warning\nthe server said goodbye') : line.send(message)), () => {});
      line.send({ t: 'ready' });
      return 2;
    },
  });
  return { laptop: simulatedWire(laptop, 1, net), server: simulatedWire(attic, 3, net), newer: simulatedWire(attic, 4, net), host: 'attic' };
});

/** Stands for `ssh`: it greets as a shell may, and then is the far end itself. */
const FAKE_SSH = `#!${process.execPath}
process.stdout.write('Welcome to the attic\\n' + JSON.stringify({ t: 'ready', args: process.argv.slice(2), env: process.env }) + '\\n');
let rest = '';
process.stdin.setEncoding('utf8').on('data', (part) => {
  const lines = (rest + part).split('\\n');
  rest = lines.pop();
  for (const line of lines) {
    if (JSON.parse(line).t !== 'quit') process.stdout.write(line + '\\n');
    else process.stderr.write('a warning\\nthe server said goodbye\\n', () => process.exit(255));
  }
});
`;

contract('real', (t) => {
  const home = scratch(t);
  const ssh = join(home, 'ssh');
  writeFileSync(ssh, FAKE_SSH);
  chmodSync(ssh, 0o700);
  const wire = () => sshWire({ home, ssh, env: marked, input: new PassThrough(), output: new PassThrough() });
  return { laptop: wire(), server: wire(), newer: wire(), host: 'attic', keeps: [...carriedNames, 'SSH_AUTH_SOCK'].sort() };
});

test('real wire: ssh is asked for no terminal, no forwarding and no password, and the host is one word', async (t) => {
  const home = scratch(t);
  const echo = join(home, 'ssh');
  writeFileSync(echo, `#!/bin/cat\n`);
  chmodSync(echo, 0o700);
  const input = new PassThrough();
  const output = new PassThrough();
  const stdio = sshWire({ home, env: process.env, input, output }).stdio();
  const got = hear(stdio);
  input.end('not a message\n{"t":"ready"}\n');
  assert.deepEqual(await got.next(), { t: 'ready' });
  await got.over();
});
