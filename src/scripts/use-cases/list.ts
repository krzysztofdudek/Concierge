import { done, type Outcome } from '../../shared/domain/refusal.ts';
import { safe } from '../../shared/domain/secrets.ts';
import { parseAbout } from '../domain/about.ts';
import type { Library } from '../ports/library.ts';

export async function listScripts(library: Library): Promise<Outcome> {
  const { folder, scripts } = await library.list();
  const out = scripts.map(({ name, about }) => {
    const { does, page } = about === null ? { does: 'has no About.md', page: '' } : parseAbout(about);
    return safe`${name}\n${[page, does].filter(Boolean).map((line) => safe`    ${line}`).join('\n')}`;
  });
  return done(out, scripts.length ? [] : [safe`no script in ${folder}`]);
}
