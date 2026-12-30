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

/** Which computers are connected, which are off, and which would be started by a connection and so need a `there`. */
export type Noted = { connected: string[]; off: string[]; needsThere: string[] };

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
  /** Writes down, for `serve`, how it stands with the computers now. */
  note(computers: Noted): Promise<void>;
  /** What the `serve` that runs here wrote down; null when none runs. */
  noted(): Promise<Noted | null>;
  /** Writes down when the computer with the browser was last heard here. It stays. */
  hear(name: string, at: number): Promise<void>;
  lastHeard(): Promise<{ name: string; at: number } | null>;
  /** The commands that were started here and still run. Only after `claim`, so none is another `serve`'s. */
  left(): Promise<Running[]>;
  start(args: string[], heard: (to: 'out' | 'err', line: string) => void): Running;
  /** Starts a command of the person that lives on by itself, and says how it ended. */
  tell(command: readonly string[]): Promise<number>;
  /** The folders of this computer that nothing said to another one names. */
  places: { home: string; user: string };
};
