import type { Safe } from './secrets.ts';

export type Kind = 'wrong' | 'failed' | 'signed-out' | 'refused' | 'busy';
export type Refusal = { readonly refused: Kind; readonly why: Safe; readonly noNote?: boolean };

/** What a command comes to: what it prints, and why it did not do what was asked, when it did not. */
export type Outcome = { out: Safe[]; err: Safe[]; refusal?: Refusal; ends?: Kind;
  /** The code of a command that another computer ran. */
  code?: number };

/** What was thrown, as far as its first line: a browser's error goes on with its own log. */
export const firstLine = (e: unknown): string => String((e as Error | undefined)?.message ?? e).split('\n')[0] ?? '';

export const refuse = (refused: Kind, why: Safe): Refusal => ({ refused, why });
export const isRefusal = (value: unknown): value is Refusal => typeof value === 'object' && value !== null && 'refused' in value;
export const done = (out: Safe[] = [], err: Safe[] = []): Outcome => ({ out, err });
export const failed = (refusal: Refusal, out: Safe[] = [], err: Safe[] = []): Outcome => ({ out, err, refusal });
