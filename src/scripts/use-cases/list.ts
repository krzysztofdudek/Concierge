import { profileOfFolder } from '../../browser/use-cases/area.ts';
import type { Areas } from '../../browser/ports/areas.ts';
import { known, type Command } from '../../browser/use-cases/command.ts';
import { done, failed, isRefusal, type Outcome } from '../../shared/domain/refusal.ts';
import { safe } from '../../shared/domain/secrets.ts';
import { parseAbout } from '../domain/about.ts';
import type { Library } from '../ports/library.ts';

/** Where no name is given and no area is found, it is the general folder: a person may have no areas at all. */
export async function listScripts(command: Command & { library: Library; areas: Areas; folder: string }, given: string | null): Promise<Outcome> {
  const name = given ?? await profileOfFolder(command, null);
  if (isRefusal(name)) return failed(name);
  const unknown = name === null ? null : await known(command, name);
  if (unknown) return failed(unknown);
  const { folder, scripts } = await command.library.list(name, !!command.fence);
  const shown = scripts.filter((one) => command.mayRun?.includes(one.name) ?? true);
  const out = shown.map(({ name, about, writes }) => {
    const { does, page } = about === null ? { does: 'has no About.md', page: '' } : parseAbout(about);
    return safe`${name}${writes ? safe` (changes the page)` : safe``}\n${[page, does].filter(Boolean).map((line) => safe`    ${line}`).join('\n')}`;
  });
  // Another computer is told on which computer they lie, not where.
  const where = command.fence ? safe`the folder of "${name}" on ‹computer›` : safe`${folder}`;
  return done([safe`scripts in ${where}`, ...out], shown.length ? [] : [command.mayRun ? safe`no script that this computer may run in ${where}` : safe`no script in ${where}`]);
}
