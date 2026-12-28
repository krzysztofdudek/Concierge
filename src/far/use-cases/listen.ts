import { done, failed, refuse, type Outcome } from '../../shared/domain/refusal.ts';
import { safe } from '../../shared/domain/secrets.ts';
import type { Clock } from '../../shared/ports/clock.ts';
import { BEAT, older, SILENT, WIRE } from '../domain/talk.ts';
import type { Program } from '../../shared/ports/program.ts';
import type { Line, Wire } from '../ports/wire.ts';
import { heard, type Heard } from './heard.ts';

type Asker = { id: number; line: Line; got: Heard; greeted: boolean; asked: boolean };

export type Listening = { clock: Clock; wire: Wire; program: Program; stopping?: boolean };

/** The end of the line on the asking computer: it takes the commands there and passes them over. */
export async function listen(at: Listening): Promise<Outcome> {
  const serve = at.wire.stdio();
  const from = heard(serve);
  const askers = new Map<number, Asker>();
  let ids = 0;
  let peer: { name: string; wire: unknown } | null = null;
  const come: Line[] = [];
  const desk = await at.wire.desk((line) => come.push(line));
  if (!desk) return failed(refuse('failed', safe`the desk of this computer cannot be opened`));
  serve.send({ t: 'ready', wire: WIRE, name: at.program.name });
  let beat = at.clock.now() + BEAT;
  let last = at.clock.now();
  let written = -Infinity;
  /** For `status`, once no line is left. */
  const remember = async (atLeast: number) => {
    if (peer?.wire !== WIRE || last - written < atLeast) return;
    written = last;
    await at.program.hear(peer.name, last);
  };

  const end = (asker: Asker, message: object) => {
    asker.line.send({ t: 'end', ...message });
    asker.line.close();
    askers.delete(asker.id);
  };
  const wrongVersion = () => `the two computers speak different versions: update concierge on ${older(peer?.wire, `the computer with the browser (${peer?.name})`)}`;
  const greet = (asker: Asker) => {
    if (!peer) return;
    if (peer.wire !== WIRE) return end(asker, { code: 1, why: wrongVersion() });
    // A computer that has just fallen asleep was heard a moment ago: it is asked whether it is there.
    serve.send({ t: 'there', id: asker.id });
  };

  const news = () => come.length > 0 || from.news() || [...askers.values()].some((one) => one.got.news()) || !!at.stopping;
  let taken = false;
  // Once a newer one has the desk, what was asked here still runs to its end.
  while (!from.over && !at.stopping && at.clock.now() - last < SILENT && !(taken && ![...askers.values()].some((one) => one.asked))) {
    if (!taken && !(await desk.holds())) {
      taken = true;
      serve.send({ t: 'taken' });
      // One that has not asked yet finds the new desk.
      for (const asker of [...askers.values()]) if (!asker.asked) { asker.line.close(); askers.delete(asker.id); }
      continue;
    }
    for (const line of come.splice(0)) {
      const asker: Asker = { id: ++ids, line, got: heard(line), greeted: false, asked: false };
      askers.set(asker.id, asker);
      if (peer) greet(asker);
      else line.send({ t: 'waits' });
    }
    for (const message of from.came.splice(0)) {
      last = at.clock.now();
      if (message.t === 'hello') {
        peer = { name: String(message.name), wire: message.wire };
        for (const asker of [...askers.values()]) if (!asker.greeted) greet(asker);
        continue;
      }
      const asker = askers.get(message.id as number);
      if (!asker) continue;
      if (message.t === 'here') {
        asker.greeted = true;
        asker.line.send({ t: 'peer', name: peer?.name });
      } else if (message.t === 'end') end(asker, message);
      else asker.line.send(message);
    }
    await remember(BEAT);
    for (const asker of [...askers.values()]) {
      for (const message of asker.got.came.splice(0)) {
        if (message.t !== 'ask' || asker.asked || !asker.greeted) continue;
        asker.asked = true;
        serve.send({ ...message, id: asker.id });
      }
      if (asker.got.over) {
        if (asker.asked) serve.send({ t: 'stop', id: asker.id });
        askers.delete(asker.id);
      }
    }
    if (at.clock.now() >= beat) {
      serve.send({ t: 'alive' });
      beat = at.clock.now() + BEAT;
    }
    await at.clock.wait(news, beat);
  }

  await remember(0);
  // One that has not asked yet may ask the next `listen`.
  for (const asker of askers.values()) {
    if (asker.asked) asker.line.send({ t: 'end', code: 1, broken: true });
    asker.line.close();
  }
  await desk.close();
  serve.close();
  return done();
}
