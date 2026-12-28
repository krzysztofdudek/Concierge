import { sourcesOf } from './lib/tree.mjs';

const HOME = 'src/browser/adapters/browser/';

export async function check({ files: [file] }) {
  if (file.path.startsWith(HOME)) return [];
  return (await sourcesOf(file))
    .filter(({ name }) => name !== null && /^playwright(-core)?(\/|$)/.test(name))
    .map(({ line, name }) => ({ line, message: `imports ${name}; only ${HOME} does, so go through the browser port` }));
}
