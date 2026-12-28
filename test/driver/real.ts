// What the tests of the real side need of this computer. The one place that may look again and again.
import { spawn } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

export function scratch(t: { after(end: () => unknown): void }): string {
  const folder = mkdtempSync(join(tmpdir(), 'concierge-test-'));
  t.after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }));
  return folder;
}

/** Stands for Chromium where only its process matters: it never gets ready. */
export function neverReady(folder: string): string {
  const file = join(folder, 'chromium.mjs');
  writeFileSync(file, `#!${process.execPath}\nsetInterval(() => {}, 1000);\n`);
  chmodSync(file, 0o700);
  return file;
}

/** The command as it is shipped. */
/** The command as it is shipped, from the root of the repository. */
export const shipped = 'bin/concierge.mjs';

/** Concierge's own Chromium, borrowed from the home of this computer. */
export const borrowedBrowsers = (): string => process.env.CONCIERGE_BROWSERS
  || join(process.env.CONCIERGE_HOME || join(homedir(), '.oma', 'concierge'), 'program', 'browsers');

export type Program = { pid: number; out(): string; err(): string; done: Promise<number>; says(pattern: RegExp): Promise<void>; tell(words: string): void; kill(signal?: NodeJS.Signals): void };

export function program(args: string[], env: Record<string, string> = {}): Program {
  const child = spawn(process.execPath, args, { env: { ...process.env, ...env } });
  let out = '';
  let err = '';
  child.stdout.on('data', (part) => { out += part; });
  child.stderr.on('data', (part) => { err += part; });
  const done = new Promise<number>((resolve) => child.on('close', (code) => resolve(code ?? -1)));
  return {
    pid: child.pid!,
    out: () => out,
    err: () => err,
    done,
    says: (pattern) => new Promise((resolve, reject) => {
      const look = () => { if (pattern.test(out + err)) resolve(); };
      child.stdout.on('data', look);
      child.stderr.on('data', look);
      void done.then(() => { look(); reject(new Error(`it ended without saying ${pattern}: ${err}`)); });
      look();
    }),
    tell: (words) => { child.stdin.write(words); },
    kill: (signal) => { child.kill(signal); },
  };
}

export const lives = (pid: number): boolean => {
  try { process.kill(pid, 0); return true; } catch {
    return false; // no such process
  }
};

/** For what nobody announces, such as what a program writes down. */
export async function looked(what: () => boolean, label: string): Promise<void> {
  for (let n = 0; !what(); n++) {
    if (n > 2000) throw new Error(`never saw ${label}`);
    await new Promise((done) => setTimeout(done, 10));
  }
}

/** Closes every tab of the browser of a profile, as a person who closes its window does, over the browser's own protocol. */
export async function personCloses(profile: string): Promise<void> {
  const { ws } = JSON.parse(readFileSync(join(profile, 'concierge.json'), 'utf8')) as { ws: string };
  const talk = new WebSocket(ws);
  await new Promise((open, broke) => { talk.onopen = open; talk.onerror = broke; });
  let sent = 0;
  const ask = <T>(method: string, params = {}) => new Promise<T>((answered) => {
    const id = ++sent;
    const hear = (message: MessageEvent) => {
      const said = JSON.parse(String(message.data)) as { id?: number; result: T };
      if (said.id !== id) return;
      talk.removeEventListener('message', hear);
      answered(said.result);
    };
    talk.addEventListener('message', hear);
    talk.send(JSON.stringify({ id, method, params }));
  });
  const { targetInfos } = await ask<{ targetInfos: { targetId: string; type: string }[] }>('Target.getTargets');
  for (const { targetId, type } of targetInfos) if (type === 'page') await ask('Target.closeTarget', { targetId });
  talk.close();
}
