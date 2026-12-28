import { fault } from '../../../src/shared/domain/fault.ts';
import { folderLabel, isPlainName } from '../../../src/shared/domain/names.ts';
import type { Results } from '../../../src/shared/ports/results.ts';
import type { Computer } from '../computer.ts';

export const simulatedResults = (computer: Computer, pid: number): Results => ({
  async folder(label, out) {
    await computer.gate(pid, 'folder');
    const path = out ?? `/made-up/results/${computer.results.size + 1} ${folderLabel(label)}`;
    const files = computer.results.get(path) ?? new Map();
    computer.results.set(path, files);
    computer.folders.push({ pid, path });
    return {
      path,
      async write(name, data) {
        if (!isPlainName(name)) throw fault(`"${name}" is not a plain file name`);
        await computer.gate(pid, 'write');
        files.set(name, data);
        return `${path}/${name}`;
      },
    };
  },
});
