import { fault } from '../../../src/shared/domain/fault.ts';
import { folderLabel, isPlainName } from '../../../src/shared/domain/names.ts';
import type { Results } from '../../../src/shared/ports/results.ts';
import type { Computer } from '../computer.ts';

export const simulatedResults = (computer: Computer, pid: number): Results => ({
  async folder(label, out) {
    await computer.gate(pid, 'folder');
    const path = out ?? `/made-up/results/${++computer.foldersMade} ${folderLabel(label)}`;
    const files = computer.results.get(path) ?? new Map();
    computer.results.set(path, files);
    computer.folders.push({ pid, path });
    const wrote = new Set<string>();
    return {
      path,
      async write(name, data) {
        if (!isPlainName(name)) throw fault(`"${name}" is not a plain file name`);
        await computer.gate(pid, 'write');
        files.set(name, data);
        wrote.add(name);
        return `${path}/${name}`;
      },
      async names() {
        await computer.gate(pid);
        return [...(computer.results.get(path)?.keys() ?? [])].sort();
      },
      async read(name) {
        await computer.gate(pid);
        const data = computer.results.get(path)?.get(name);
        return data === undefined ? null : typeof data === 'string' ? data : new TextDecoder().decode(data);
      },
      async takeBack() {
        await computer.gate(pid);
        for (const name of wrote) computer.results.get(path)?.delete(name);
        wrote.clear();
      },
      async remove() {
        await computer.gate(pid);
        const lost = [...(computer.results.get(path)?.keys() ?? [])].filter((name) => name !== 'result.json');
        if (lost.length) computer.wrongs.push(`process ${pid} removed saved files: ${lost.join(', ')}`);
        computer.results.delete(path);
      },
    };
  },
});
