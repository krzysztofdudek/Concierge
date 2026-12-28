import type { Owner } from '../domain/profile.ts';

export type Waiting = { what: string; pid: number; since: number; tabs: boolean };

export type Place = {
  /** Whether this place is the oldest, and who is before it: who holds the turn, or else who is next. */
  /** `gone` when the queue was deleted under it. */
  state(): Promise<{ first: boolean; ahead: Waiting | null; held: boolean; gone: boolean }>;
  /** Takes the turn; only the oldest may. */
  hold(): Promise<boolean>;
  others(): Promise<Waiting[]>;
  /** Gives the turn back, if it was held, and leaves the queue. */
  leave(): Promise<void>;
};

/** The queue of each profile. Places of processes that are gone are gone too. */
export type Queue = {
  /** This command, and whether one that was is still there. */
  self(): Promise<Owner>;
  lives(owner: Owner): Promise<boolean>;
  join(profile: string, what: string, tabs: boolean): Promise<Place>;
  /** Deletes the queue of a profile, with every place in it. */
  drop(profile: string): Promise<void>;
  look(profile: string): Promise<{ holder: Waiting | null; waiting: Waiting[] }>;
};
