/** The plan of a write, in the folder of its results, and the files that go out with it. */
export type Plans = {
  /** False when the folder holds a plan already, which stays as it is. */
  save(folder: string, text: string): Promise<boolean>;
  /** Null where the folder holds no plan. `folder` comes back as its whole path. */
  load(folder: string): Promise<{ folder: string; text: string; used: boolean } | null>;
  /** Marks the plan as used; false when it was, so that of two at once one goes on. */
  use(folder: string): Promise<boolean>;
  /** A file of this computer, seen from the folder `from`; null when it cannot be read. */
  file(from: string, path: string): Promise<{ path: string; bytes: Uint8Array; sha256: string } | null>;
};
