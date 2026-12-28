import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chmod, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseConfig } from '../../../shared/domain/config.ts';
import { keepsWindow } from '../../domain/profile.ts';
import type { Profiles } from '../../ports/profiles.ts';

// What `tmutil addexclusion` writes, a binary plist that holds "com.apple.backupd". tmutil itself takes seconds.
const TIME_MACHINE_SKIPS = `62706c69737430305f1011${Buffer.from('com.apple.backupd').toString('hex')}08000000000000010100000000000000010000000000000000000000000000001c`;

// The signature of the Cache Directory Tagging Specification; backup programs skip such a folder.
const TAG = 'Signature: 8a477f597d28d172789f06886806bc55\n';

export type ProfilesOptions = {
  /** Stands for `xattr`; null where there is no Time Machine. */
  timeMachine?: string | null;
};

export function diskProfiles(home: string, { timeMachine = process.platform === 'darwin' ? 'xattr' : null }: ProfilesOptions = {}): Profiles {
  const local = join(home, 'data', 'local');
  const root = join(local, 'profiles');

  /** Closed to others, and left out by backup programs. Says what could not be done. */
  async function close(name: string): Promise<string | null> {
    await chmod(root, 0o700);
    await chmod(join(root, name), 0o700);
    const tag = join(local, 'CACHEDIR.TAG');
    if (existsSync(tag)) return null;
    let warning: string | null = null;
    if (timeMachine) {
      try { execFileSync(timeMachine, ['-wx', 'com.apple.metadata:com_apple_backup_excludeItem', TIME_MACHINE_SKIPS, local], { stdio: 'ignore' }); } catch {
        warning = `Time Machine was not told to leave out ${local}`; // the profile works all the same
      }
    }
    await writeFile(tag, TAG);
    return warning;
  }

  return {
    async list() {
      return existsSync(root) ? (await readdir(root)).sort() : [];
    },
    async add(name) {
      await mkdir(join(root, name), { recursive: true, mode: 0o700 });
      return close(name);
    },
    mend: close,
    async has(name) {
      return existsSync(join(root, name));
    },
    async keepsWindow(name) {
      const file = join(home, 'config', 'config.json');
      return existsSync(file) && keepsWindow(parseConfig(await readFile(file, 'utf8'), file), name);
    },
  };
}
