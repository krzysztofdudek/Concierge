import type { Safe } from '../domain/secrets.ts';

export type ResultFolder = {
  path: string;
  /** Writes a plain file of this folder and says where it lies. */
  write(name: string, data: Safe<string> | Safe<Uint8Array>): Promise<string>;
};

export type Results = {
  /** The folder of a run: `out` when the person named one, else a new one that is called after `label`. */
  folder(label: string, out?: string): Promise<ResultFolder>;
};
