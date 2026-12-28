/** The `concierge` of this computer, as far as it serves another one. */
export type Running = {
  /** The code it ended with, after all it printed was heard. */
  done: Promise<number>;
  stop(): void;
  /** For one that does not heed `stop`. */
  kill(): void;
};

/** A folder for the results of one ask. */
export type Scratch = {
  path: string;
  files(): Promise<{ name: string; data: Uint8Array }[]>;
  remove(): Promise<void>;
};

export type Program = {
  /** What this computer calls itself. */
  name: string;
  /** `config.json` as it is now; nothing where there is none. */
  settings(): Promise<{ config: unknown } | { broken: string }>;
  /** False when another `serve` runs here. It is given back when the process ends. */
  claim(): Promise<boolean>;
  /** Removes what an earlier `serve` left. */
  clean(): Promise<void>;
  scratch(): Promise<Scratch>;
  /** The commands that were started here and still run. Only after `claim`, so none is another `serve`'s. */
  left(): Promise<Running[]>;
  start(args: string[], heard: (to: 'out' | 'err', line: string) => void): Running;
  /** The folders of this computer that nothing said to another one names. */
  places: { home: string; user: string };
};
