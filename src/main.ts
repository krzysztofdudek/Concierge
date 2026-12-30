import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Ports } from './app.ts';
import { diskAreas } from './browser/adapters/areas/disk.ts';
import { chromiumBrowser } from './browser/adapters/browser/chromium.ts';
import { diskProfiles } from './browser/adapters/profiles/disk.ts';
import { diskQueue, startOf } from './browser/adapters/queue/disk.ts';
import { openDoor } from './doors/cli.ts';
import { localProgram } from './shared/adapters/program/local.ts';
import { sshWire } from './far/adapters/wire/ssh.ts';
import { diskScheduleMemory } from './schedules/adapters/memory/disk.ts';
import { diskPlans } from './scripts/adapters/plans/disk.ts';
import { diskMemory } from './scripts/adapters/memory/disk.ts';
import { diskLibrary } from './scripts/adapters/library/disk.ts';
import { systemPresence } from './shared/adapters/presence/system.ts';
import { systemClock } from './shared/adapters/clock/system.ts';
import { diskResults } from './shared/adapters/results/disk.ts';

const home = resolve(process.env.CONCIERGE_HOME || join(homedir(), '.oma', 'concierge'));
const browsers = resolve(process.env.CONCIERGE_BROWSERS || join(home, 'program', 'browsers'));

function ports(): Ports {
  const clock = systemClock();
  return {
    clock,
    results: diskResults(home, clock),
    profiles: diskProfiles(home),
    queue: diskQueue(home, clock),
    browser: chromiumBrowser({ home, browsers, clock, env: process.env }),
    library: diskLibrary(home),
    memory: diskMemory(home),
    plans: diskPlans(),
    schedules: diskScheduleMemory(home),
    areas: diskAreas(homedir()),
    folder: process.cwd(),
    wire: sshWire({ home, env: process.env }),
    presence: systemPresence({ clock, env: process.env }),
    program: localProgram({ home, user: homedir(), command: [process.execPath, process.argv[1]!], clock, env: process.env, startOf }),
  };
}

const door = openDoor(ports, { out: (line) => console.log(line), err: (line) => console.error(line) });

// Leaving at once would cut off output that a pipe has not taken yet.
const leave = (code: number) => process.stdout.write('', () => process.exit(code));
process.once('SIGINT', () => void door.stop(130).then(leave));
process.once('SIGTERM', () => void door.stop(143).then(leave));
process.once('SIGHUP', () => void door.stop(143).then(leave));

leave(await door.run(process.argv.slice(2)));
