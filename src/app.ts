import { profileOfFolder } from './browser/use-cases/area.ts';
import { close, turns } from './browser/use-cases/close.ts';
import type { Command } from './browser/use-cases/command.ts';
import { forget, type Forget } from './browser/use-cases/forget.ts';
import { addProfile, listProfiles } from './browser/use-cases/profiles.ts';
import { signIn } from './browser/use-cases/sign-in.ts';
import { status } from './browser/use-cases/status.ts';
import type { Areas } from './browser/ports/areas.ts';
import type { Browser } from './browser/ports/browser.ts';
import type { Profiles } from './browser/ports/profiles.ts';
import type { Queue } from './browser/ports/queue.ts';
import { check } from './pages/use-cases/check.ts';
import { look, type Look } from './pages/use-cases/look.ts';
import { requests, type Requests } from './pages/use-cases/requests.ts';
import type { Library } from './scripts/ports/library.ts';
import { listScripts } from './scripts/use-cases/list.ts';
import { run, type Run } from './scripts/use-cases/run.ts';
import { failed, isRefusal, type Outcome } from './shared/domain/refusal.ts';
import type { Safe } from './shared/domain/secrets.ts';
import type { Clock } from './shared/ports/clock.ts';
import type { Results } from './shared/ports/results.ts';

export type Ports = { clock: Clock; results: Results; profiles: Profiles; queue: Queue; browser: Browser; library: Library; areas: Areas; folder: string };

/** The application of one command: its ports are made for it, so the queue and the browser know whose tabs and place are whose. */
export function makeApp(ports: Ports, say: (line: Safe) => void) {
  const command: Command & { results: Results; library: Library; areas: Areas; folder: string } = { ...ports, say, tabs: new Set(), turns: new Set() };
  /** Without a name it is the profile of the area of the folder. */
  const named = async (name: string | null, then: (name: string) => Promise<Outcome>): Promise<Outcome> => {
    const found = name ?? await profileOfFolder(command);
    return isRefusal(found) ? failed(found) : then(found);
  };
  return {
    profiles: () => listProfiles(command),
    addProfile: (name: string) => addProfile(command, name),
    signIn: (given: string | null, addresses: string[], waitMin?: number) => named(given, (name) => signIn(command, name, addresses, waitMin)),
    check: (given: string | null, addresses: string[], waitMin?: number) => named(given, (name) => check(command, name, addresses, waitMin)),
    look: (given: string | null, address: string, options: Look) => named(given, (name) => look(command, name, address, options)),
    requests: (given: string | null, address: string, options: Requests) => named(given, (name) => requests(command, name, address, options)),
    run: (name: string | null, script: string, options: Run) => run(command, name, script, options),
    status: () => status(command),
    forget: (name: string, options: Forget) => forget(command, name, options),
    scripts: (given: string | null) => listScripts(command, given),
    turns: (given: string | null) => named(given, (name) => turns(command, name)),
    close: (given: string | null, waitMin?: number) => named(given, (name) => close(command, name, waitMin)),
    /** Closes the tabs of its command and leaves the queue. */
    async stop() {
      command.stopping = true;
      await Promise.all([...command.tabs].map((tab) => tab.close()));
      await Promise.all([...command.turns].map((turn) => turn.release()));
    },
  };
}

export type App = ReturnType<typeof makeApp>;
