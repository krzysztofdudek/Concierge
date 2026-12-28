/** Why a line is over; `code` is the one `ssh` ended with, `said` all that was complained of, where there was any. */
export type Over = { why: string; code: number | null; said?: string };

export type Line = {
  send(message: object): void;
  /** Once: every message that came and comes, then that the line is over. */
  listen(take: (message: Record<string, unknown>) => void, over: (why: Over) => void): void;
  close(): void;
};

export type Desk = {
  /** False once a newer one took it over. */
  holds(): Promise<boolean>;
  close(): Promise<void>;
};

export type Wire = {
  /** To another computer by `ssh`, where `concierge listen` is started. Without a command it is looked for in the usual places. */
  reach(to: { ssh: string; command: string | null }): Line;
  /** The other end of that line, as `listen` has it. */
  stdio(): Line;
  /** Takes the commands of this computer, which only the person can reach. The newest takes it over. */
  desk(asker: (line: Line) => void): Promise<Desk>;
  /** To the desk of this computer; null when there is none. */
  call(): Promise<Line | null>;
};
