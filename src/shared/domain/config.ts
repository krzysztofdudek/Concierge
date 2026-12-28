import { fault } from './fault.ts';

/** `config/config.json` as the person wrote it. One that is broken is named, so that it can be mended. */
export function parseConfig(text: string, file: string): unknown {
  try { return JSON.parse(text); } catch (e) {
    throw fault(`${file} is not valid JSON: ${(e as Error).message}`);
  }
}

/** The scripts folder that is a profile's alone, as the person wrote it. */
export const ownScripts = (config: unknown, name: string): string | null =>
  (config as { profiles?: Record<string, { scripts?: string }> } | null)?.profiles?.[name]?.scripts || null;

export const quietProfile = (config: unknown, name: string): boolean =>
  (config as { profiles?: Record<string, { quiet?: boolean }> } | null)?.profiles?.[name]?.quiet === true;

type Member = { key: string; from: number; value: number; to: number };

/** The members of the object that opens at `open`, in a text that is valid JSON. */
function members(text: string, open: number): Member[] {
  const space = (at: number) => { while (/\s/.test(text[at] ?? '')) at++; return at; };
  const stringEnd = (at: number) => { for (at++; text[at] !== '"'; at++) if (text[at] === '\\') at++; return at + 1; };
  const valueEnd = (at: number) => {
    let depth = 0;
    for (;; at++) {
      const sign = text[at] ?? '';
      if (sign === '"') { at = stringEnd(at) - 1; if (!depth) return at + 1; }
      else if (sign === '{' || sign === '[') depth++;
      else if (sign === '}' || sign === ']') { if (--depth === 0) return at + 1; if (depth < 0) return at; }
      else if (!depth && /[,\s]/.test(sign)) return at;
    }
  };
  const found: Member[] = [];
  for (let at = space(open + 1); text[at] === '"';) {
    const afterKey = stringEnd(at);
    const value = space(space(afterKey) + 1);
    const to = valueEnd(value);
    found.push({ key: JSON.parse(text.slice(at, afterKey)) as string, from: at, value, to });
    const next = space(to);
    at = text[next] === ',' ? space(next + 1) : next;
  }
  return found;
}

/** The text of a valid `config.json` without the profile's member, and every other character as it was. */
export function withoutProfile(text: string, name: string): string {
  const profiles = members(text, text.indexOf('{')).findLast((one) => one.key === 'profiles');
  if (!profiles || text[profiles.value] !== '{') return text;
  const all = members(text, profiles.value);
  const at = all.findIndex((one) => one.key === name);
  if (at < 0) return text;
  const [before, gone, after] = [all[at - 1], all[at] as Member, all[at + 1]];
  const cut = after ? [gone.from, after.from] : before ? [before.to, gone.to] : [profiles.value + 1, profiles.to - 1];
  return withoutProfile(text.slice(0, cut[0]) + text.slice(cut[1]), name);
}
