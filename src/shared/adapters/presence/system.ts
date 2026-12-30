import { spawn } from 'node:child_process';
import { carried } from '../../domain/environment.ts';
import { startsOnConnect } from '../../domain/presence.ts';
import type { Clock } from '../../ports/clock.ts';
import type { Answer, Presence } from '../../ports/presence.ts';

const LONGEST = 10_000;

export type PresenceOptions = { clock: Clock; env: NodeJS.ProcessEnv; ssh?: string };

export function systemPresence({ clock, env, ssh = 'ssh' }: PresenceOptions): Presence {
  const asking = new Map<string, Promise<Answer>>();

  /** `code` is null when it was ended after ten seconds. */
  async function run([executable = '', ...args]: readonly string[], more: string[], heard: boolean): Promise<{ code: number | null; said: string; failed?: string }> {
    let said = '';
    let over = false;
    let end = () => {};
    const done = new Promise<{ code: number | null; failed?: string }>((resolve) => {
      try {
        // A group of its own, so that what a script of the person started ends with it.
        const child = spawn(executable, args, { detached: true, stdio: ['ignore', heard ? 'pipe' : 'ignore', 'ignore'], env: carried(env, process.platform === 'linux', more) });
        child.stdout?.setEncoding('utf8').on('data', (part: string) => { said += part; });
        end = () => {
          if (!child.pid) return;
          try { process.kill(-child.pid, 'SIGKILL'); } catch (e) {
            if ((e as NodeJS.ErrnoException).code !== 'ESRCH') throw e;
          }
        };
        child.on('error', (e) => resolve({ code: 127, failed: e.message }));
        child.on('close', (code) => resolve({ code }));
      } catch (e) {
        // A command that `spawn` refuses at once, as one without a right to run it on some systems.
        resolve({ code: 127, failed: (e as Error).message });
      }
    }).finally(() => { over = true; });
    const late = clock.wait(() => over, clock.now() + LONGEST).then((inTime) => {
      if (inTime) return done;
      end();
      return done.then(() => ({ code: null }));
    });
    return { ...await Promise.race([done, late]), said };
  }

  async function look({ ssh: host, there }: { ssh: string; there: readonly string[] | null }): Promise<Answer> {
    if (there) {
      const { code, failed } = await run(there, [], false);
      return failed === undefined ? { is: code === 0 ? 'there' : 'gone' } : { is: 'gone', failed };
    }
    const { code, said, failed } = await run([ssh, '-G', '--', host], ['SSH_AUTH_SOCK'], true);
    if (code !== 0) return { is: 'untold', failed: failed ?? `"ssh -G" ended with ${code ?? 'no answer in ten seconds'}` };
    return { is: startsOnConnect(said) ? 'untold' : 'there' };
  }

  return {
    ask(computer) {
      // By its `there` where it has one: a schedule knows it by no other word.
      const key = JSON.stringify(computer.there ?? computer.ssh);
      let one = asking.get(key);
      if (!one) asking.set(key, one = look(computer).finally(() => asking.delete(key)));
      return one;
    },
  };
}
