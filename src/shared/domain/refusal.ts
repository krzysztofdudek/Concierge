import { safe, sitesOnly, type Safe } from './secrets.ts';

export type Kind = 'wrong' | 'failed' | 'signed-out' | 'refused' | 'busy';
export type Refusal = { readonly refused: Kind; readonly why: Safe; readonly noNote?: boolean;
  /** What a quiet profile says instead: no address, no value of an argument, no title. */
  readonly hushed?: Safe };

/** What a command comes to: what it prints, and why it did not do what was asked, when it did not. */
export type Outcome = { out: Safe[]; err: Safe[]; refusal?: Refusal; ends?: Kind;
  /** The code of a command that another computer ran. */
  code?: number };

/** What was thrown, as far as its first line: a browser's error goes on with its own log. */
export const firstLine = (e: unknown): string => String((e as Error | undefined)?.message ?? e).split('\n')[0] ?? '';

export const refuse = (refused: Kind, why: Safe): Refusal => ({ refused, why });
/** One whose sentence holds nothing that a quiet profile keeps to itself. */
export const told = (refused: Kind, why: Safe): Refusal => ({ refused, why, hushed: why });

export const UNSAID = safe`it did not come through; why is not said for a quiet profile`;
const HUSHED: Partial<Record<Kind, Safe>> = { failed: UNSAID, 'signed-out': safe`signed out: sign in again`, refused: safe`the page refused. Stopped, no second try.` };

export const hush = ({ refused, why, hushed, noNote }: Refusal): Refusal => {
  const quiet = hushed ?? HUSHED[refused] ?? sitesOnly(why);
  return { refused, why: quiet, hushed: quiet, ...(noNote ? { noNote } : {}) };
};
export const isRefusal = (value: unknown): value is Refusal => typeof value === 'object' && value !== null && 'refused' in value;
export const done = (out: Safe[] = [], err: Safe[] = []): Outcome => ({ out, err });
export const failed = (refusal: Refusal, out: Safe[] = [], err: Safe[] = []): Outcome => ({ out, err, refusal });
