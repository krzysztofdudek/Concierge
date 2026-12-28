/** The name of a linked file, without its folders, and one that is not taken yet. */
export function fileName(address: string, taken: Set<string>): string {
  let last = new URL(address).pathname.split('/').pop() ?? '';
  try { last = decodeURIComponent(last); } catch { /* as it stands */ }
  const clean = (last.split(/[/\\]/).pop() ?? '').replace(/[\x00-\x1f:*?"<>|]/g, '').replace(/^\.+/, '').slice(-150) || 'file';
  const dot = clean.lastIndexOf('.') > 0 ? clean.lastIndexOf('.') : clean.length;
  let name = clean;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${clean.slice(0, dot)}-${n}${clean.slice(dot)}`;
  taken.add(name.toLowerCase());
  return name;
}

export const isPlainName = (name: string): boolean => name !== '' && name !== '.' && name !== '..' && !/[/\\\0]/.test(name);

/** What a folder of results is called, from words that came from outside. */
export const folderLabel = (words: string): string => words.replace(/[^\w.-]+/g, '-').slice(0, 60);
