import { close, turns } from './browser/use-cases/close.ts';
import type { Command } from './browser/use-cases/command.ts';
import { addProfile, listProfiles } from './browser/use-cases/profiles.ts';
import { signIn } from './browser/use-cases/sign-in.ts';
import type { Browser } from './browser/ports/browser.ts';
import type { Profiles } from './browser/ports/profiles.ts';
import type { Queue } from './browser/ports/queue.ts';
import { check } from './pages/use-cases/check.ts';
import { look, type Look } from './pages/use-cases/look.ts';
import { requests, type Requests } from './pages/use-cases/requests.ts';
import type { Library } from './scripts/ports/library.ts';
import { listScripts } from './scripts/use-cases/list.ts';
import { run, type Run } from './scripts/use-cases/run.ts';
import type { Safe } from './shared/domain/secrets.ts';
import type { Clock } from './shared/ports/clock.ts';
import type { Results } from './shared/ports/results.ts';

export type Ports = { clock: Clock; results: Results; profiles: Profiles; queue: Queue; browser: Browser; library: Library };

/** The application of one command: its ports are made for it, so the queue and the browser know whose tabs and place are whose. */
export function makeApp(ports: Ports, say: (line: Safe) => void) {
  const command: Command & { results: Results; library: Library } = { ...ports, say, tabs: new Set(), turns: new Set() };
  return {
    profiles: () => listProfiles(command),
    addProfile: (name: string) => addProfile(command, name),
    signIn: (name: string, addresses: string[], waitMin?: number) => signIn(command, name, addresses, waitMin),
    check: (name: string, addresses: string[], waitMin?: number) => check(command, name, addresses, waitMin),
    look: (name: string, address: string, options: Look) => look(command, name, address, options),
    requests: (name: string, address: string, options: Requests) => requests(command, name, address, options),
    run: (name: string, script: string, options: Run) => run(command, name, script, options),
    scripts: () => listScripts(command.library),
    turns: (name: string) => turns(command, name),
    close: (name: string, waitMin?: number) => close(command, name, waitMin),
    /** Closes the tabs of its command and leaves the queue. */
    async stop() {
      await Promise.all([...command.tabs].map((tab) => tab.close()));
      await Promise.all([...command.turns].map((turn) => turn.release()));
    },
  };
}

export type App = ReturnType<typeof makeApp>;
