import { areasThatFit, cardsOf, writtenFolder } from '../../../src/browser/domain/area.ts';
import type { Areas } from '../../../src/browser/ports/areas.ts';
import type { Computer } from '../computer.ts';

export const simulatedAreas = (computer: Computer, pid: number): Areas => ({
  async fitting(folder) {
    await computer.gate(pid);
    const { home } = computer;
    const files = ['.oma', '.config'].flatMap((where) => [...computer.cards]
      .filter(([path]) => path.startsWith(`${home}/${where}/areas/`)).sort(([a], [b]) => a.localeCompare(b))
      .map(([path, text]) => ({ path, text })));
    const { cards, unread } = cardsOf(files);
    const around = [...computer.origins.keys()].filter((root) => folder === root || folder.startsWith(`${root}/`)).sort((a, b) => b.length - a.length)[0];
    const written = cards.map((card) => ({ ...card, folders: card.folders.map((one) => writtenFolder(one, home)) }));
    return { names: areasThatFit(written, folder, (around !== undefined && computer.origins.get(around)) || null), unread };
  },
});
