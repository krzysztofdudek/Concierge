// The network between made-up computers. A line is two ends; what one sends the other takes, unless the line is silent.
import { lineReader } from '../../../src/far/domain/lines.ts';
import type { Line, Over, Wire } from '../../../src/far/ports/wire.ts';
import type { Computer } from '../computer.ts';
import type { Answer } from '../../../src/shared/ports/presence.ts';

type End = { computer: Computer; pid: number; take: ((message: Record<string, unknown>) => void) | null; tell: ((why: Over) => void) | null; came: string[]; over: Over | null; peer: End };

export type Host = {
  computer: Computer;
  listen(command: string | null, line: Line): number | null;
  refuses?: string;
  off?: boolean;
  /** Its `there` still says yes until then, though it is going down. */
  answersUntil?: number;
  /** Connecting to it starts it, and `ssh -G` shows so. */
  starts?: boolean;
  /** Its `there` does not come back. */
  hangs?: boolean;
};

export type Net = {
  /** Computers by the word that `ssh` takes for them, with what starts `listen` there. */
  hosts: Map<string, Host>;
  /** Every question whether a computer runs, and every time somebody connected to one that was off or going down. */
  asked: string[];
  asking: Map<string, Promise<Answer>>;
  woken: string[];
  desks: Map<Computer, { pid: number; asker: (line: Line) => void }>;
  ends: Set<End>;
  /** Nothing gets through between computers, in either direction, and nothing says so. */
  silent: boolean;
  cut(why?: string): void;
};

export function makeNet(): Net {
  const net: Net = {
    hosts: new Map(),
    asked: [],
    asking: new Map(),
    woken: [],
    desks: new Map(),
    ends: new Set(),
    silent: false,
    cut(why = 'the connection broke') {
      for (const end of [...net.ends]) if (end.computer !== end.peer.computer) finish(net, end, over(why, 255));
    },
  };
  return net;
}

/** As `ssh`: why is the last line of what was said. */
const over = (said: string, code: number): Over => ({ why: said.split('\n').at(-1)!, code, said });

function finish(net: Net, end: End, why: Over) {
  if (end.over) return;
  end.over = why;
  net.ends.delete(end);
  queueMicrotask(() => {
    if (!end.computer.dead.has(end.pid)) end.tell?.(why);
    end.computer.touch();
  });
}

function lineOf(net: Net, end: End): Line {
  const deliver = () => {
    if (!end.take || end.computer.dead.has(end.pid) || end.computer.asleep) return;
    const read = lineReader(Number.MAX_SAFE_INTEGER, end.take);
    for (const line of end.came.splice(0)) read(`${line}\n`);
  };
  return {
    send(message) {
      const { peer } = end;
      if (end.over || peer.over || (net.silent && peer.computer !== end.computer)) return;
      const { speaks } = end.computer;
      peer.came.push(JSON.stringify(speaks !== null && 'wire' in message ? { ...message, wire: speaks } : message));
      queueMicrotask(() => {
        peer.computer.deliveries.forEach((one) => one());
        peer.computer.touch();
      });
    },
    listen(take, over) {
      end.take = take;
      end.tell = over;
      end.computer.deliveries.add(deliver);
      queueMicrotask(deliver);
      if (end.over) over(end.over);
    },
    close() {
      finish(net, end, { why: 'closed', code: null });
      // The other side of a broken or silent line hears nothing of it.
      if (!net.silent || end.peer.computer === end.computer) queueMicrotask(() => finish(net, end.peer, { why: 'the connection ended', code: null }));
    },
  };
}

export function simulatedPair(net: Net, near: { computer: Computer; pid: number }, far: { computer: Computer; pid: number }): [Line, Line] {
  const end = (of: { computer: Computer; pid: number }) => ({ ...of, take: null, tell: null, came: [] as string[], over: null }) as unknown as End;
  const [one, other] = [end(near), end(far)];
  one.peer = other;
  other.peer = one;
  net.ends.add(one).add(other);
  return [lineOf(net, one), lineOf(net, other)];
}

export function simulatedWire(computer: Computer, pid: number, net: Net, stdio: Line | null = null): Wire {
  return {
    reach({ ssh, command }) {
      const host = net.hosts.get(ssh);
      if (host?.off) net.woken.push(`ssh ${ssh}, after it was switched off`);
      const unreachable = !host || net.silent || host.computer.asleep || (host.off && !host.starts);
      const [near, far] = simulatedPair(net, { computer, pid }, { computer: host?.computer ?? computer, pid: 0 });
      const started = unreachable ? null : host.listen(command, far);
      if (started === null) {
        queueMicrotask(() => far.close());
        const why = unreachable ? { why: 'no route to the computer', code: 255 } : host.refuses ? over(host.refuses, 2) : { why: 'sh: concierge: not found', code: 127 };
        return { ...near, listen: (_take, over) => queueMicrotask(() => over(why)) };
      }
      for (const end of net.ends) if (end.pid === 0 && end.computer === host!.computer) end.pid = started;
      return near;
    },
    stdio: () => stdio!,
    async desk(asker) {
      await computer.gate(pid);
      const mine = { pid, asker };
      net.desks.set(computer, mine);
      computer.touch();
      return {
        async holds() { await computer.gate(pid); return net.desks.get(computer) === mine; },
        async close() {
          if (net.desks.get(computer) === mine) net.desks.delete(computer);
          for (const end of [...net.ends]) if (end.computer === computer && end.pid === pid && end.peer.computer === computer) lineOf(net, end).close();
          computer.touch();
        },
      };
    },
    async call() {
      await computer.gate(pid);
      const desk = net.desks.get(computer);
      if (!desk || computer.dead.has(desk.pid)) return null;
      const [near, far] = simulatedPair(net, { computer, pid }, { computer, pid: desk.pid });
      desk.asker(far);
      computer.touch();
      return near;
    },
  };
}

/** What a process that died held is over for whoever is on the other end. */
export function diedOn(net: Net, computer: Computer, pid: number) {
  if (net.desks.get(computer)?.pid === pid) net.desks.delete(computer);
  for (const end of [...net.ends]) {
    if (end.computer !== computer || end.pid !== pid) continue;
    net.ends.delete(end);
    end.over = { why: 'the process died', code: null };
    if (!net.silent || end.peer.computer === computer) finish(net, end.peer, { why: 'the connection ended', code: null });
  }
}
