import { execFileSync } from 'node:child_process';
import { accessSync, constants, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { chmod, lstat, mkdir, readdir, readFile, readlink, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { ownScripts, parseConfig, quietProfile, withoutProfile } from '../../../shared/domain/config.ts';
import { isProfileName, keepsWindow, languageOf } from '../../domain/profile.ts';
import type { Profiles } from '../../ports/profiles.ts';

// What `tmutil addexclusion` writes, a binary plist that holds "com.apple.backupd". tmutil itself takes seconds.
const TIME_MACHINE_SKIPS = `62706c69737430305f1011${Buffer.from('com.apple.backupd').toString('hex')}08000000000000010100000000000000010000000000000000000000000000001c`;

// The signature of the Cache Directory Tagging Specification; backup programs skip such a folder.
const TAG = 'Signature: 8a477f597d28d172789f06886806bc55\n';

export type ProfilesOptions = {
  /** Stands for `xattr`; null where there is no Time Machine. */
  timeMachine?: string | null;
  /** How long to wait for another command that is writing the settings. */
  lockWaitMs?: number;
};

// Loading it says on stderr that it is experimental, which is no line for a person who runs a command.
function sqlite(): typeof import('node:sqlite') {
  const { emitWarning } = process;
  process.emitWarning = () => {};
  try { return process.getBuiltinModule('node:sqlite'); } finally { process.emitWarning = emitWarning; }
}

export function diskProfiles(home: string, { timeMachine = process.platform === 'darwin' ? 'xattr' : null, lockWaitMs = 10_000 }: ProfilesOptions = {}): Profiles {
  const local = join(home, 'data', 'local');
  const root = join(local, 'profiles');
  const config = join(home, 'config', 'config.json');
  const unsigned = (name: string) => join(root, name, 'concierge-nobody-signed-in');
  const ASIDE = /^\.forgotten-([a-z0-9][a-z0-9-]*)\.\d+$/;
  const entries = async () => (existsSync(root) ? (await readdir(root)).sort() : []);
  const whyOf = (name: string) => join(local, 'why', name);
  let kept = 0;
  const names = async () => (await entries()).filter(isProfileName);

  function unwritable(folder: string): boolean {
    let at = folder;
    while (!existsSync(at) && dirname(at) !== at) at = dirname(at);
    if (!statSync(at).isDirectory()) return true;
    try { accessSync(at, constants.W_OK | constants.X_OK); return false; } catch {
      return true; // no right to write there
    }
  }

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
    list: names,
    async add(name) {
      const fresh = !existsSync(join(root, name));
      await mkdir(join(root, name), { recursive: true, mode: 0o700 });
      if (fresh) await writeFile(unsigned(name), '');
      return close(name);
    },
    mend: close,
    async has(name) {
      return existsSync(join(root, name));
    },
    async keepsWindow(name) {
      return existsSync(config) && keepsWindow(parseConfig(await readFile(config, 'utf8'), config), name);
    },
    async quiet(name) {
      return existsSync(config) && quietProfile(parseConfig(await readFile(config, 'utf8'), config), name);
    },
    async language() {
      return existsSync(config) ? languageOf(parseConfig(await readFile(config, 'utf8'), config)) : null;
    },
    async ownScripts(name) {
      return existsSync(config) ? ownScripts(parseConfig(await readFile(config, 'utf8'), config), name) : null;
    },
    async signedIn(name) {
      return !existsSync(unsigned(name));
    },
    async noteSignIn(name) {
      await rm(unsigned(name), { force: true });
    },
    async trouble() {
      if (existsSync(config)) {
        try { JSON.parse(await readFile(config, 'utf8')); } catch (e) {
          if (e instanceof SyntaxError) return `${config} is not valid JSON: mend it or take it away`;
          const { code } = e as NodeJS.ErrnoException;
          if (!code) throw e;
          return `${config} cannot be read (${code}): give yourself the right to read it`;
        }
      }
      const turns = join(local, 'turns');
      const folders = [join(home, 'config'), join(home, 'data', 'results'), root, turns];
      for (const folder of folders) if (unwritable(folder)) return `${folder} cannot be written: make it a folder that you may write in`;
      for (const folder of (await names()).flatMap((name) => [join(root, name), join(turns, name)])) {
        if (unwritable(folder)) return `${folder} cannot be written: make it a folder that you may write in`;
      }
      return null;
    },
    async setAside(name) {
      const folder = join(root, name);
      const points = (await lstat(folder)).isSymbolicLink() ? await readlink(folder) : null;
      const taken = new Set(await entries());
      let n = 1;
      while (taken.has(`.forgotten-${name}.${n}`)) n++;
      // Before the profile goes: after it, no forget would come back for them.
      await rm(whyOf(name), { recursive: true, force: true });
      await rename(folder, join(root, `.forgotten-${name}.${n}`));
      return points;
    },
    async keepWhy(name, at, reason) {
      const folder = whyOf(name);
      await mkdir(folder, { recursive: true, mode: 0o700 });
      await chmod(folder, 0o700);
      // Sorted by their names they lie in the order they came.
      const file = join(folder, `${String(at).padStart(15, '0')}-${process.pid}-${String(kept++).padStart(4, '0')}.txt`);
      await writeFile(file, `${reason}\n`, { mode: 0o600 });
      for (const old of (await readdir(folder)).sort().slice(0, -20)) await rm(join(folder, old), { force: true });
      return file;
    },
    async leftovers() {
      return [...new Set((await entries()).flatMap((entry) => ASIDE.exec(entry)?.[1] ?? []))];
    },
    async erase(name) {
      // `rm` takes a link away and never what it points to.
      for (const entry of await entries()) {
        if (ASIDE.exec(entry)?.[1] !== name) continue;
        const folder = join(root, entry);
        try { await rm(folder, { recursive: true, force: true, maxRetries: 5 }); } catch (e) {
          const { code } = e as NodeJS.ErrnoException;
          if (!code) throw e;
          return `${folder} cannot be erased (${code}): give yourself the right to write in it and in its folders`;
        }
      }
      return null;
    },
    async dropSettings(name) {
      if (!existsSync(config)) return;
      mkdirSync(local, { recursive: true });
      // The system takes this lock back from a process that dies, so none is ever left behind.
      const lock = new (sqlite().DatabaseSync)(join(local, 'settings.lock'), { timeout: lockWaitMs });
      try {
        lock.exec('BEGIN EXCLUSIVE');
        const text = readFileSync(config, 'utf8');
        parseConfig(text, config);
        const without = withoutProfile(text, name);
        if (without === text) return;
        // Whole or not at all, and where the person keeps the file behind a link, the link stays.
        const file = realpathSync(config);
        writeFileSync(`${file}.${process.pid}.tmp`, without, { mode: statSync(file).mode });
        renameSync(`${file}.${process.pid}.tmp`, file);
      } finally {
        lock.close();
      }
    },
  };
}
