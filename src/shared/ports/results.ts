import type { Safe } from '../domain/secrets.ts';

export type ResultFolder = {
  path: string;
  /** Writes a plain file of this folder and says where it lies. */
  write(name: string, data: Safe<string> | Safe<Uint8Array>): Promise<string>;
  /** The files that lie in it. */
  names(): Promise<string[]>;
  /** Null where there is no such file. */
  read(name: string): Promise<string | null>;
  remove(): Promise<void>;
  /** Removes the files that were written by this folder, and no other. */
  takeBack(): Promise<void>;
};

export type Results = {
  /** The folder of a run: `out` when the person named one, else a new one that is called after `label`. */
  folder(label: string, out?: string): Promise<ResultFolder>;
};
