export type Profiles = {
  list(): Promise<string[]>;
  /** Makes it, when it is not there yet, closed to others and left out by backup programs. Says what of that could not be done. */
  add(name: string): Promise<string | null>;
  /** For one that is about to be used: closes and marks it again. */
  mend(name: string): Promise<string | null>;
  has(name: string): Promise<boolean>;
  keepsWindow(name: string): Promise<boolean>;
};
