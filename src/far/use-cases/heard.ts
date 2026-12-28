import type { Line, Over } from '../ports/wire.ts';

export type Heard = { came: Record<string, unknown>[]; over: Over | null; news(): boolean };

/** What a line brings, kept until whoever reads it looks. */
export function heard(line: Line): Heard {
  const got: Heard = { came: [], over: null, news: () => got.came.length > 0 || got.over !== null };
  line.listen((message) => got.came.push(message), (why) => { got.over = why; });
  return got;
}
