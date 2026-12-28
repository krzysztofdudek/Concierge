// What goes to another computer names no folder of this one.
import { COMPUTER } from './talk.ts';

const PATH = `a path on ${COMPUTER}`;
/** Where folders of a computer begin; a path of a web page may look like any other. */
const SYSTEM = String.raw`(?<![\w.\-/])(?:\/(?:Applications|Library|Users|Volumes|etc|home|mnt|opt|private|root|snap|srv|tmp|usr|var)(?=\/)|[A-Za-z]:\\)`;
/** A space belongs to a path only where the next word goes on with it. */
const REST = String.raw`(?:[^\s'"<>\\,;:)\]` + '`' + String.raw`]| (?=[^\s'"\/]+\/))*`;

const literal = (folder: string) => `${folder.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`;

function without(text: string, roots: readonly string[]): string {
  const root = `(?:${roots.join('|')})`;
  return text
    .replace(new RegExp(`(['"])${root}[^'"\\n]*\\1`, 'g'), `$1${PATH}$1`)
    .replace(new RegExp(`${root}${REST}`, 'g'), PATH);
}

/** Of the folders given, and all that lies in them. */
export const withoutFolders = (text: string, folders: readonly string[]): string => without(text, folders.map(literal));

/** Of a sentence, which holds no content of a page: any folder a system has, too. */
export const withoutPaths = (text: string, folders: readonly string[]): string => without(text, [...folders.map(literal), SYSTEM]);

/** The `result.json` of a run, whose `missing` holds sentences beside what a script and a page gave. */
export function withoutPathsInMissing(text: string, folders: readonly string[]): string {
  let result: { missing?: unknown };
  try { result = JSON.parse(text) as { missing?: unknown }; } catch (e) {
    if (e instanceof SyntaxError) return text;
    throw e;
  }
  if (!Array.isArray(result?.missing)) return text;
  const missing = result.missing.map((one: unknown) => (typeof one === 'string' ? withoutPaths(one, folders) : one));
  return `${JSON.stringify({ ...result, missing }, null, 2)}\n`;
}
