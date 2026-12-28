/** What the schedules know from one run to the next, on this computer. */
export type Memory = {
  read(): Promise<string | null>;
  /** Puts what `to` makes of it in its place, with nobody in between: `serve` and a command may both write. */
  change(to: (text: string | null) => string): Promise<void>;
  /** Moves what is kept out of the way, when `broken` says so of it, and says where it lies now. */
  aside(broken: (text: string) => boolean): Promise<string | null>;
};
