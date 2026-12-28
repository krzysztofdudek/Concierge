import { fault } from './fault.ts';

/** `config/config.json` as the person wrote it. One that is broken is named, so that it can be mended. */
export function parseConfig(text: string, file: string): unknown {
  try { return JSON.parse(text); } catch (e) {
    throw fault(`${file} is not valid JSON: ${(e as Error).message}`);
  }
}
