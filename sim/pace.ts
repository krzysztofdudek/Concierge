/**
 * Where an operation can be held: it starts, stands still and goes on when it is released. This is the one file of the
 * simulator that touches a timer.
 */
export type Pace = {
  /** Stands still when somebody holds the operation. */
  take(operation: string): Promise<void>;
  /** The next such operation that starts stands still. */
  hold(operation: string): void;
  release(operation: string): void;
  /** Resolves when such an operation stands still. */
  reached(operation: string): Promise<void>;
};

type Gate = { reached: PromiseWithResolvers<void>; released: PromiseWithResolvers<void>; taken: boolean };

export function makePace(): Pace {
  const gates = new Map<string, Gate[]>();
  const gatesOf = (operation: string) => gates.get(operation) ?? (gates.set(operation, []).get(operation) as Gate[]);
  const oldest = (operation: string) => {
    const gate = gatesOf(operation)[0];
    if (!gate) throw new Error(`nothing holds ${operation}`);
    return gate;
  };
  return {
    async take(operation) {
      const gate = gatesOf(operation).find(({ taken }) => !taken);
      if (!gate) return;
      gate.taken = true;
      gate.reached.resolve();
      await gate.released.promise;
    },
    hold(operation) { gatesOf(operation).push({ reached: Promise.withResolvers(), released: Promise.withResolvers(), taken: false }); },
    release(operation) { oldest(operation).released.resolve(); gatesOf(operation).shift(); },
    reached: (operation) => oldest(operation).reached.promise,
  };
}

/** The time of this computer, for the small web server that stands in front of a real browser. */
export const moment = () => Date.now();

/** Everything that can go on has gone on: nothing simulated waits on the machine, so one turn of its loop is enough. */
export const drained = () => new Promise<void>((done) => { setImmediate(done); });

/** For what stands in front of a person: an answer that takes a moment, and looking again for what nobody announces. */
export const later = (ms: number) => new Promise<void>((done) => { setTimeout(done, ms); });
