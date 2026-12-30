import type { Answer, Presence } from '../../../src/shared/ports/presence.ts';
import type { Computer } from '../computer.ts';
import type { Net } from '../far/wire.ts';

/** In a made-up computer the `there` of another one is `["runs", <the word ssh takes>]`. */
export function simulatedPresence(computer: Computer, pid: number, net: Net): Presence {
  async function look({ ssh, there }: { ssh: string; there: readonly string[] | null }): Promise<Answer> {
    await computer.gate(pid, 'presence');
    net.asked.push(there ? there.join(' ') : `ssh -G ${ssh}`);
    if (!there) return { is: net.hosts.get(ssh)?.starts ? 'untold' : 'there' };
    if (there[0] !== 'runs') return { is: 'gone', failed: `spawn ${there[0]} ENOENT` };
    const host = net.hosts.get(there[1] ?? '');
    if (host?.hangs) {
      const until = computer.now + 10_000;
      while (computer.now < until) {
        computer.sleep(pid, until);
        await computer.changed();
      }
      computer.sleepers.delete(pid);
      return { is: 'gone' };
    }
    return { is: host && (!host.off || computer.now < (host.answersUntil ?? 0)) ? 'there' : 'gone' };
  }
  return {
    ask(one) {
      const key = `${pid} ${JSON.stringify(one.there ?? one.ssh)}`;
      let asked = net.asking.get(key);
      if (!asked) net.asking.set(key, asked = look(one).finally(() => net.asking.delete(key)));
      return asked;
    },
  };
}
