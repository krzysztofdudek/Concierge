import { areaProfile, profileOfFolder } from './browser/use-cases/area.ts';
import { close, closeAll, turns } from './browser/use-cases/close.ts';
import type { Command } from './browser/use-cases/command.ts';
import { makeFence } from './browser/use-cases/fence.ts';
import { forget, type Forget } from './browser/use-cases/forget.ts';
import { addProfile, listProfiles } from './browser/use-cases/profiles.ts';
import { signIn } from './browser/use-cases/sign-in.ts';
import { status } from './browser/use-cases/status.ts';
import type { Areas } from './browser/ports/areas.ts';
import type { Browser } from './browser/ports/browser.ts';
import type { Profiles } from './browser/ports/profiles.ts';
import type { Queue } from './browser/ports/queue.ts';
import { isElsewhere } from './far/domain/computers.ts';
import type { Program } from './far/ports/program.ts';
import type { Line, Wire } from './far/ports/wire.ts';
import { listen } from './far/use-cases/listen.ts';
import { reachable, send, type Sent } from './far/use-cases/send.ts';
import { serve } from './far/use-cases/serve.ts';
import { served } from './far/use-cases/status.ts';
import { ask, type Asking } from './pages/use-cases/ask.ts';
import { check } from './pages/use-cases/check.ts';
import { look, type Look } from './pages/use-cases/look.ts';
import { requests, type Requests } from './pages/use-cases/requests.ts';
import type { Library } from './scripts/ports/library.ts';
import { listScripts } from './scripts/use-cases/list.ts';
import { run, type Run } from './scripts/use-cases/run.ts';
import { failed, isRefusal, type Outcome } from './shared/domain/refusal.ts';
import type { Safe } from './shared/domain/secrets.ts';
import { VERSION } from './shared/domain/version.ts';
import type { Clock } from './shared/ports/clock.ts';
import type { Results } from './shared/ports/results.ts';

export type Ports = { clock: Clock; results: Results; profiles: Profiles; queue: Queue; browser: Browser; library: Library; areas: Areas; folder: string; wire: Wire; program: Program };

/** The application of one command: its ports are made for it, so the queue and the browser know whose tabs and place are whose. */
export function makeApp(ports: Ports, say: (line: Safe) => void, limited = false, print: (line: Safe) => void = () => {}) {
  const command: Command & { results: Results; library: Library; areas: Areas; folder: string } = { ...ports, say, tabs: new Set(), turns: new Set(), ...(limited ? { fence: makeFence(ports.browser) } : {}) };
  /** Without a name it is the profile of the area of the folder. */
  const named = async (name: string | null, then: (name: string) => Promise<Outcome>): Promise<Outcome> => {
    const found = name ?? await profileOfFolder(command);
    return isRefusal(found) ? failed(found) : then(found);
  };
  const far = { ...ports, say, print, lines: new Set<Line>(), stopping: false };
  let serving: Promise<Outcome> | null = null;
  return {
    /** Whether the browser of this computer is on another one. */
    async away() {
      const read = await ports.program.settings();
      return 'config' in read && isElsewhere(read.config);
    },
    areaProfile: () => areaProfile(command),
    send: (sent: Sent) => send(far, sent),
    reachable: () => reachable(far, VERSION),
    serve: () => (serving = serve(far)),
    listen: () => (serving = listen(far)),
    profiles: () => listProfiles(command),
    addProfile: (name: string) => addProfile(command, name),
    signIn: (given: string | null, addresses: string[], waitMin?: number) => named(given, (name) => signIn(command, name, addresses, waitMin)),
    check: (given: string | null, addresses: string[], waitMin?: number) => named(given, (name) => check(command, name, addresses, waitMin)),
    look: (given: string | null, address: string, options: Look) => named(given, (name) => look(command, name, address, options)),
    ask: (given: string | null, page: string, address: string, options: Asking) => named(given, (name) => ask(command, name, page, address, options)),
    requests: (given: string | null, address: string, options: Requests) => named(given, (name) => requests(command, name, address, options)),
    run: (name: string | null, script: string, options: Run) => run(command, name, script, options),
    status: async () => served(ports.program, await status(command), VERSION),
    forget: (name: string, options: Forget) => forget(command, name, options),
    scripts: (given: string | null) => listScripts(command, given),
    turns: (given: string | null) => named(given, (name) => turns(command, name)),
    close: (given: string | null, waitMin?: number) => named(given, (name) => close(command, name, waitMin)),
    closeAll: (waitMin?: number) => closeAll(command, waitMin),
    /** Closes the tabs of its command and leaves the queue. */
    async stop() {
      command.stopping = far.stopping = true;
      for (const line of far.lines) line.close();
      await serving;
      await Promise.all([...command.tabs].map((tab) => tab.close()));
      await Promise.all([...command.turns].map((turn) => turn.release()));
    },
  };
}

export type App = ReturnType<typeof makeApp>;
