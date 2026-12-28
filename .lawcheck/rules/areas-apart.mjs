const area = (path) => /^src\/([^/]+)\/(domain|ports|use-cases|adapters)\//.exec(path)?.[1];
const MAY = { pages: ['browser', 'shared'], scripts: ['browser', 'shared'] };

export async function check({ files: [file] }) {
  const own = area(file.path);
  const may = [own, ...(MAY[own] ?? ['shared'])];
  const { uses } = await file.uses();
  return (uses ?? [])
    .filter((use) => use.kind === 'file' && area(use.file) && !may.includes(area(use.file)))
    .map((use) => ({ line: use.line, message: `${own} reaches into another area, ${use.file}; it may use only ${may.join(', ')}` }));
}
