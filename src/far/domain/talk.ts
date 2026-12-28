/** The version of what the two sides say to each other. */
export const WIRE = 1;
export const BEAT = 10_000;
export const SILENT = 30_000;
/** How much of a file one message carries. */
export const PIECE = 256 * 1024;

/** What stands in a line in place of a folder or a name that only one side knows. */
export const FOLDER = '‹folder›';
export const COMPUTER = '‹computer›';

export const older = (theirs: unknown, other: string): string => (typeof theirs === 'number' && theirs > WIRE ? 'this computer' : other);
