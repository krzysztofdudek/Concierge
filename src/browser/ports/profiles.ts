import type { Safe } from '../../shared/domain/secrets.ts';

export type Profiles = {
  list(): Promise<string[]>;
  /** Makes it, when it is not there yet, closed to others and left out by backup programs. Says what of that could not be done. */
  add(name: string): Promise<string | null>;
  /** For one that is about to be used: closes and marks it again. */
  mend(name: string): Promise<string | null>;
  has(name: string): Promise<boolean>;
  keepsWindow(name: string): Promise<boolean>;
  /** Whether what is written and said for it names no address, value of an argument or title. */
  quiet(name: string): Promise<boolean>;
  /** The language the person set for the browser, or null. */
  language(): Promise<string | null>;
  /** The scripts folder that is its alone, as the settings write it, or null. */
  ownScripts(name: string): Promise<string | null>;
  /** False for one that was made and where no sign-in has ended yet. */
  signedIn(name: string): Promise<boolean>;
  noteSignIn(name: string): Promise<void>;
  /** What keeps the settings from being read or a folder from being written, and what mends it. Changes nothing. */
  trouble(): Promise<string | null>;
  /** Takes it out of the profiles in one step, to be erased. Says where a link pointed, which is left alone. */
  setAside(name: string): Promise<string | null>;
  /** The names that were set aside and are not erased yet. */
  leftovers(): Promise<string[]>;
  /** Says why, when it cannot. */
  erase(name: string): Promise<string | null>;
  /** Takes its member out of the configuration and leaves the rest as it was. */
  dropSettings(name: string): Promise<void>;
  /** Keeps the whole reason of a failure for this computer alone, the last twenty of a profile, and says where. `setAside` takes them away. */
  keepWhy(name: string, at: number, reason: Safe): Promise<string>;
};
