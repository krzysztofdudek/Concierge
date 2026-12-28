import type { Queue, Waiting } from '../../../src/browser/ports/queue.ts';
import type { Computer, Place } from '../computer.ts';

const waiting = ({ what, pid, since, tabs }: Place): Waiting => ({ what, pid, since, tabs: tabs === true });

export function simulatedQueue(computer: Computer, pid: number): Queue {
  // The places of processes that are gone are gone too.
  const live = (profile: string) => (computer.queues.get(profile) ?? []).filter((one) => !computer.dead.has(one.pid));
  const holder = (profile: string) => live(profile).find((one) => one.id === computer.held.get(profile));
  let next = 0;
  return {
    async self() {
      await computer.gate(pid);
      return { pid };
    },
    async lives(owner) {
      await computer.gate(pid);
      // A number that no process of this computer ever had names none.
      return owner.pid <= computer.pid && !computer.dead.has(owner.pid);
    },
    async join(profile, what, tabs) {
      await computer.gate(pid, 'join');
      const id = pid * 1000 + next++;
      computer.queues.set(profile, [...live(profile), { id, pid, what, since: computer.now, tabs }]);
      computer.touch();
      return {
        async state() {
          await computer.gate(pid);
          const has = holder(profile);
          const ahead = has ?? live(profile).find((one) => one.id !== id);
          return { first: live(profile)[0]?.id === id, held: has !== undefined, ahead: ahead ? waiting(ahead) : null, gone: !live(profile).some((one) => one.id === id) };
        },
        async hold() {
          await computer.gate(pid, 'hold');
          if (holder(profile) || !live(profile).some((one) => one.id === id)) return false;
          computer.held.set(profile, id);
          computer.holding.add({ profile, id, pid });
          computer.touch();
          return true;
        },
        async others() {
          await computer.gate(pid);
          return live(profile).filter((one) => one.id !== id).map(waiting);
        },
        async leave() {
          await computer.gate(pid);
          if (computer.held.get(profile) === id) computer.held.delete(profile);
          for (const one of computer.holding) if (one.id === id) computer.holding.delete(one);
          if (computer.queues.has(profile)) computer.queues.set(profile, live(profile).filter((one) => one.id !== id));
          computer.touch();
        },
      };
    },
    async drop(profile) {
      await computer.gate(pid, 'drop queue');
      computer.queues.delete(profile);
      computer.held.delete(profile);
      for (const one of computer.holding) if (one.profile === profile) computer.holding.delete(one);
      computer.writes.push({ pid, what: 'drop queue', profile });
      computer.touch();
    },
    async look(profile) {
      await computer.gate(pid);
      const has = holder(profile);
      return { holder: has ? waiting(has) : null, waiting: live(profile).filter((one) => one !== has).map(waiting) };
    },
  };
}
