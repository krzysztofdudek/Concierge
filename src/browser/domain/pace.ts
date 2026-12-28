export const PAUSE_MS = 500;
export const SHORTEST_PAUSE_MS = 300;
export const RETRY_MS = 30_000;
export const LONGEST_WAIT_MS = 5 * 60_000;
export const RETRIES = 3;
export const MOST = 500;

/** A condition that says: this wait is only for time to pass, unless the work is over. The simulator looks for `nap`. */
export const nap = (over: () => boolean) => Object.assign(() => over(), { nap: true });

export const pauseOf = (asked: unknown): number =>
  typeof asked === 'number' && Number.isFinite(asked) ? Math.max(SHORTEST_PAUSE_MS, asked) : PAUSE_MS;

export const saysWait = (status: number) => status === 429 || status === 503;

/** `Retry-After` is a number of seconds or a date. A header that came more than once is joined by commas. */
export function retryMs(header: string | null | undefined, now: number): number {
  // The comma after the name of a day is the date's own.
  const waits = (header ?? '').split(/(?<!\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*),/).flatMap((part) => {
    const text = part.trim();
    if (/^\d+$/.test(text)) return [Number(text) * 1000];
    const date = /[a-z]/i.test(text) ? Date.parse(text) : Number.NaN;
    return Number.isNaN(date) ? [] : [Math.max(0, date - now)];
  });
  return waits.length ? Math.max(...waits) : RETRY_MS;
}
