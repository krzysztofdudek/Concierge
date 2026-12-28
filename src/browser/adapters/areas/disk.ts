import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { areasThatFit, cardsOf, writtenFolder, type CardFile } from '../../domain/area.ts';
import type { Areas } from '../../ports/areas.ts';

const missing = (e: unknown): boolean => ['ENOENT', 'ENOTDIR'].includes((e as NodeJS.ErrnoException).code ?? '');

const textOf = (file: string): Promise<string | null> => readFile(file, 'utf8').catch((e: unknown) => {
  if (missing(e)) return null;
  throw e;
});

/** A folder that is there and cannot be opened may hold a card, so it is named like one. */
async function filesOf(folder: string): Promise<CardFile[]> {
  let names: string[];
  try { names = (await readdir(folder)).sort(); } catch (e) {
    return missing(e) ? [] : [{ path: `${folder}/*.json`, text: null }]; // any other failure is told as a card that cannot be read
  }
  return Promise.all(names.filter((name) => name.endsWith('.json')).map(async (name) => {
    const path = join(folder, name);
    return { path, text: await readFile(path, 'utf8').catch(() => {
      return null; // a link that leads nowhere or a closed file: any failure makes it a card that cannot be read
    }) };
  }));
}

/** The address of `origin` of the repository around a folder, from git's own files; a worktree names its repository there. */
async function originOf(folder: string): Promise<string | null> {
  for (let at = folder; ; at = dirname(at)) {
    const dot = join(at, '.git');
    const found = await stat(dot).catch((e: unknown) => {
      if (missing(e)) return null;
      throw e;
    });
    if (!found) {
      if (at === dirname(at)) return null;
      continue;
    }
    const own = found.isDirectory() ? dot : resolve(at, /^gitdir: (.*)$/m.exec((await textOf(dot)) ?? '')?.[1]?.trim() ?? '.git');
    const common = await textOf(join(own, 'commondir'));
    const config = await textOf(join(common === null ? own : resolve(own, common.trim()), 'config'));
    let origin = false;
    for (const line of (config ?? '').split('\n')) {
      const section = /^\s*\[(.*)\]/.exec(line);
      if (section) { origin = /^remote\s+"origin"$/i.test(section[1]!); continue; }
      const url = origin ? /^\s*url\s*=\s*"?(.*?)"?\s*$/i.exec(line)?.[1] : undefined;
      if (url) return url;
    }
    return null;
  }
}

const real = (folder: string): Promise<string> => realpath(folder).catch(() => {
  return folder; // any failure leaves the pattern as the card writes it
});

export const diskAreas = (home: string): Areas => ({
  async fitting(folder) {
    const files = [...await filesOf(join(home, '.oma', 'areas')), ...await filesOf(join(home, '.config', 'areas'))];
    const { cards, unread } = cardsOf(files);
    const resolved = await Promise.all(cards.map(async (card) => ({ ...card, folders: await Promise.all(card.folders.map((one) => real(writtenFolder(one, home)))) })));
    const at = await real(folder);
    return { names: areasThatFit(resolved, at, await originOf(at)), unread };
  },
});
