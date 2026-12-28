/** An area of work, as far as its card says where it is. The form of the file is the one House Rules writes. */
export type Card = { name: string; folders: string[]; repositories: string[] };

/** A file of a folder of cards. `text` is null when it cannot be read. */
export type CardFile = { path: string; text: string | null };

// A field under `recognise` that is none of these may be a misspelt one, and then the card says something else than meant.
const RECOGNISE = ['folders', 'repositories', 'words', 'computers'];

const isList = (value: unknown): value is string[] | undefined => value === undefined || (Array.isArray(value) && value.every((one) => typeof one === 'string' && one.trim() !== ''));

function cardOf(text: string): Card | null {
  let card: { area?: unknown; name?: unknown; recognise?: Record<string, unknown> } | null;
  try { card = JSON.parse(text.replace(/^\uFEFF/, '')); } catch {
    return null; // not JSON, so no card that can be read
  }
  const recognise = card?.recognise ?? {};
  if (card?.area !== 1 || typeof card.name !== 'string' || !card.name.trim()) return null;
  if (typeof recognise !== 'object' || Array.isArray(recognise) || Object.keys(recognise).some((key) => !RECOGNISE.includes(key))) return null;
  const { folders, repositories } = recognise;
  return isList(folders) && isList(repositories) ? { name: card.name, folders: folders ?? [], repositories: repositories ?? [] } : null;
}

/** The cards in files that come in the order of their folders: of two files of one name, the first is the card. */
export function cardsOf(files: CardFile[]): { cards: Card[]; unread: string[] } {
  const seen = new Set<string>();
  const cards: Card[] = [];
  const unread: string[] = [];
  for (const { path, text } of files) {
    const file = path.slice(path.lastIndexOf('/') + 1);
    if (!file.endsWith('.json') || seen.has(file)) continue;
    seen.add(file);
    const card = text === null ? null : cardOf(text);
    if (card) cards.push(card);
    else unread.push(path);
  }
  return { cards, unread };
}

/** A folder as a card writes it, without the endings that say "and everything in it". */
export function writtenFolder(pattern: string, home: string): string {
  const bare = pattern.replace(/\/\*\*$/, '').replace(/(?<=.)\/+$/, '');
  return bare === '~' || bare.startsWith('~/') ? `${home}${bare.slice(1)}` : bare;
}

const fits = (text: string, pattern: string): boolean => new RegExp(`^${pattern.split('*').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\s\\S]*')}$`).test(text);

const folded = (path: string): string => path.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** An address without its way in, its port and `.git`: what is left names the repository. */
export function repositoryOf(address: string): string {
  let rest = address;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(rest)) rest = rest.replace(/^[^:]+:\/\//, '').replace(/^[^/@]*@/, '');
  else if (/^[^/@:]*@[^/@:]+:/.test(rest)) rest = rest.replace(/^[^@]*@/, '').replace(/:\/?/, '/');
  else if (/^[^/@:]+:[^0-9/]/.test(rest)) rest = rest.replace(':', '/');
  return rest.replace(/\/+$/, '').replace(/\.git$/, '').replace(/^([^/:]+):\d+/, '$1').toLowerCase();
}

// A `*` never reaches from the name of a server into the path behind it, so the server has to fit by itself too.
const namesRepository = (pattern: string, address: string): boolean => fits(address, pattern) && fits(address.split('/')[0]!, pattern.split('/')[0]!);

/** How long the longest folder of a card around this one is; 0 when none is. */
const depth = (card: Card, folder: string): number => Math.max(0, ...card.folders.map(folded)
  .filter((pattern) => fits(folder, pattern) || fits(folder, `${pattern}/*`)).map((pattern) => pattern.length));

/** The names of the areas that fit best: the repository decides first, then the folder, where the longer pattern wins. */
export function areasThatFit(cards: Card[], folder: string, origin: string | null): string[] {
  const address = origin === null ? null : repositoryOf(origin);
  let found = address === null ? [] : cards.filter((card) => card.repositories.some((pattern) => namesRepository(repositoryOf(pattern), address)));
  if (!found.length) {
    const depths = cards.map((card) => depth(card, folded(folder)));
    const deepest = Math.max(0, ...depths);
    found = cards.filter((_, at) => deepest > 0 && depths[at] === deepest);
  }
  return [...new Set(found.map((card) => card.name))].sort();
}

/** The profile of an area: its name in small letters, with dashes for spaces. */
export const profileOfArea = (name: string): string => name.trim().toLowerCase().replace(/\s+/g, '-');
