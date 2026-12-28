export const isProfileName = (name: string): boolean => /^[a-z0-9][a-z0-9-]*$/.test(name);

/** `config/config.json`, as far as the profiles go. */
export function keepsWindow(config: unknown, name: string): boolean {
  return (config as { profiles?: Record<string, { window?: boolean }> } | null)?.profiles?.[name]?.window === true;
}

/** `"language"` of `config.json`; null leaves the browser the language of the computer. */
export function languageOf(config: unknown): string | null {
  const language = (config as { language?: unknown } | null)?.language;
  return typeof language === 'string' && language ? language : null;
}

/** `concierge.json` in a profile: the browser that was started for it. No address yet means its start was cut; no process yet, that it is being started. */
export type BrowserState = { pid: number; window: boolean; ws: string | null; ending?: boolean };

/** Of the text of `/proc/<pid>/stat` on Linux: ended, and only waiting for somebody to take note of it. */
export const isZombie = (stat: string): boolean => stat.slice(stat.lastIndexOf(') ') + 2).startsWith('Z');

/** The command a tab belongs to: its process, told apart from a later one of the same number. */
export type Owner = { pid: number; start?: string | null };

/** A place in the queue, as it is written down. */
export type Ticket = { pid: number; start?: string | null; what: string; since: number; tabs?: boolean };

export function namesFolder(command: string, folder: string): boolean {
  const flag = `--user-data-dir=${folder}`;
  for (let at = command.indexOf(flag); at >= 0; at = command.indexOf(flag, at + 1)) {
    if (/^(\s|$)/.test(command.slice(at + flag.length))) return true;
  }
  return false;
}
