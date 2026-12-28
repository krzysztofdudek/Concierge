/** One line of JSON for each message. What is not one, or is longer than `most`, is passed over. */
export function lineReader(most: number, take: (message: Record<string, unknown>) => void): (chunk: string) => void {
  let held = '';
  let tooLong = false;
  return (chunk) => {
    const parts = chunk.split('\n');
    for (let i = 0; i < parts.length; i++) {
      if (!tooLong) held += parts[i];
      if (held.length > most) { held = ''; tooLong = true; }
      if (i === parts.length - 1) break;
      let message: unknown = null;
      if (!tooLong) {
        // A shell may greet before our first line, and the other side is not trusted.
        try { message = JSON.parse(held); } catch (e) { if (!(e instanceof SyntaxError)) throw e; }
      }
      held = '';
      tooLong = false;
      if (typeof message === 'object' && message !== null && !Array.isArray(message)) take(message as Record<string, unknown>);
    }
  };
}
