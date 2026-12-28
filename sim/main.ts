// The made-up website for the shipped `concierge`: to try it, to let an agent explore it, and to keep what it saves.
// Run it from the root of the repository.
import { spawn, execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { later } from './pace.ts';
import { serve } from './server/server.ts';
import { village } from './worlds/village.ts';

const USAGE = `node sim/main.ts demo [--window] serves a made-up website for concierge, until Ctrl-C; signed in already,
                                or with --window for a person to sign in in a window
node sim/main.ts save <folder>  keeps what this version writes down, under test/saved-worlds/<version> at a release`;
const PROGRAM = 'bin/concierge.mjs';
const PROFILE = 'demo';
/** Ends the browser of a home once this process is gone, also when it is killed and can end nothing itself. */
const LEFTOVERS = 'test/tools/leftovers.mjs';
/** Long enough to see one command wait for another. */
const SLOW_MS = 700;

/** A home of its own. The browser itself is the one this computer already has, so that it is not fetched each time. */
async function ownHome(slowMs: number) {
  const home = mkdtempSync(join(tmpdir(), 'concierge-demo-'));
  const usual = join(homedir(), '.oma', 'concierge', 'program', 'browsers');
  // A link, so that whoever uses this home needs no second setting; removing the home removes the link alone.
  if (existsSync(usual)) {
    mkdirSync(join(home, 'program'));
    symlinkSync(usual, join(home, 'program', 'browsers'));
  }
  const watcher = spawn(process.execPath, [LEFTOVERS, home], { detached: true, stdio: ['pipe', 'ignore', 'ignore'], env: { ...process.env, NODE_OPTIONS: '', WATCHED: '' } });
  watcher.unref();
  (watcher.stdin as unknown as { unref(): void }).unref();
  const env = { ...process.env, CONCIERGE_HOME: home };
  const server = await serve(village, { slow: () => later(slowMs) });
  const concierge = (...args: string[]) => new Promise<{ status: number | null; stderr: string }>((done) => {
    const child = spawn(process.execPath, [PROGRAM, ...args], { env, stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (part) => { stderr += part; });
    child.on('close', (status) => done({ status, stderr }));
  });
  const made = await concierge('profiles', 'add', PROFILE);
  if (made.status !== 0) throw new Error(made.stderr);

  /** A command that still has the browser does not keep it from ending. */
  async function endBrowsers() {
    const profiles = join(home, 'data', 'local', 'profiles');
    for (const name of readdirSync(profiles)) {
      if ((await concierge('close', name, '--wait', '0')).status === 0) continue;
      const file = join(profiles, name, 'concierge.json');
      if (!existsSync(file)) continue;
      const { pid } = JSON.parse(readFileSync(file, 'utf8')) as { pid: number };
      if (execFileSync('ps', ['-ww', '-o', 'command=', '-p', String(pid)], { encoding: 'utf8' }).includes(home)) process.kill(pid);
    }
  }

  async function end() {
    await endBrowsers();
    await server.close();
    rmSync(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }

  return { home, env, server, concierge, end };
}

/** Fills the sign-in page in the browser without a window, so that nothing appears on the screen of whoever works there. */
async function signIn(home: string, origin: string, concierge: (...args: string[]) => Promise<{ status: number | null; stderr: string }>) {
  const script = join(home, 'setup');
  mkdirSync(script);
  writeFileSync(join(script, 'script.mjs'), `export default async ({ page, args }) => {
  await page.goto(args.site + '/sign-in');
  await page.locator('#email').fill(args.email);
  await page.locator('#password').fill(args.secret);
  await page.locator('input[type=submit]').click();
  await page.waitForURL(args.site + '/');
};\n`);
  const { email, password } = village.site.account;
  const ran = await concierge('run', PROFILE, script, '--site', origin, '--email', email, '--secret', password, '--out', join(script, 'out'));
  if (ran.status !== 0) throw new Error(ran.stderr);
  rmSync(script, { recursive: true });
  // No `sign-in` ended here, so `status` would say that nobody signed in.
  rmSync(join(home, 'data', 'local', 'profiles', PROFILE, 'concierge-nobody-signed-in'), { force: true });
}

/** A write and a schedule to try by hand: two learned scripts, the settings that name one, and an alarm that writes a line. */
function learned(home: string, origin: string) {
  const script = (name: string, about: string, files: Record<string, string>) => {
    const folder = join(home, 'data', 'scripts', name);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'About.md'), `**Does:** ${about}\n**Page:** ${origin}/\n`);
    for (const [file, text] of Object.entries(files)) writeFileSync(join(folder, file), text);
  };
  script('rename-list', 'gives the list another name, --name <name>.', {
    'script.mjs': `export default async ({ page, call, log }) => {
  await page.goto('${origin}/');
  log((await call('/api/list')).json().name);
};\n`,
    'write.mjs': `export async function plan({ page, call, args }) {
  await page.goto('${origin}/');
  const { id, name } = (await call('/api/list')).json();
  return { what: \`the list "\${name}" (\${id}) gets the name "\${args.name}"\`, before: { name } };
}
export async function change({ page, call, args }) {
  await page.goto('${origin}/');
  const { name } = (await call('/api/list', { method: 'POST', body: { list: 12, name: args.name } })).json();
  return \`the list (12) has the name "\${name}"\`;
}\n`,
  });
  script('new-items', 'saves the items that came since the last run.', {
    'script.mjs': `export default async ({ page, call, memory, save, log }) => {
  await page.goto('${origin}/');
  const { items } = (await call('/api/new')).json();
  const fresh = items.filter((one) => one.id > (memory.last ?? 0));
  if (fresh.length) await save('new.json', fresh);
  log(\`\${fresh.length} new\`);
  memory.last = items[0].id;
};\n`,
  });
  const alarm = join(home, 'alarm.mjs');
  writeFileSync(alarm, `import { appendFileSync } from 'node:fs';
appendFileSync(${JSON.stringify(join(home, 'alarms.log'))}, process.argv.slice(2).join('\\t') + '\\n');\n`);
  mkdirSync(join(home, 'config'), { recursive: true });
  writeFileSync(join(home, 'config', 'config.json'), `${JSON.stringify({ schedules: { 'new-items': { profile: PROFILE, script: 'new-items', every: '1m' } }, alarm: [process.execPath, alarm] }, null, 2)}\n`);
}

async function demo(window: boolean) {
  const { home, server, concierge, end } = await ownHome(SLOW_MS);
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(signal, () => void end().then(() => process.exit(0)));
  const { account } = village.site;
  learned(home, server.origin);
  // The server must answer meanwhile, so the command runs beside this process and not in its place.
  if (!window) await signIn(home, server.origin, concierge);
  console.log(`A made-up tool library is served at ${server.origin}; its answers take a moment.
Another site, which is not part of it: ${server.elsewhere}
${window
    ? `To sign in: ${account.email}, password ${account.password}`
    : `The profile "${PROFILE}" is signed in already, as ${account.email}. \`sign-in\` opens a window; the demo does not need it.`}

In another terminal, in ${process.cwd()}:
  export CONCIERGE_HOME='${home}'

First lines to try:
  node ${PROGRAM} help
  node ${PROGRAM} look ${PROFILE} ${server.origin}/
${window
    ? `  node ${PROGRAM} sign-in ${PROFILE} ${server.origin}/sign-in      sign in in the window, then close it`
    : `  node ${PROGRAM} look ${PROFILE} ${server.origin}/loans      what only a member sees`}
  node ${PROGRAM} requests ${PROFILE} ${server.origin}/tools
A change by hand (the second line is the one the first prints):
  node ${PROGRAM} write ${PROFILE} rename-list --name Spring
  node ${PROGRAM} write --yes "<the folder>"

A schedule by hand: "new-items" runs every minute while "serve" runs.
  node ${PROGRAM} serve
  node ${PROGRAM} schedules
The items it saves lie in ${join(home, 'data', 'results')}; a fault writes a line into ${join(home, 'alarms.log')}.

Your own scripts go into ${join(home, 'data', 'scripts')}/<name>/.

Ctrl-C ends the demo; its browser and its folder go.`);
}

/** What the shipped program writes down, taken while a command of it holds the browser. */
async function save(folder: string) {
  if (existsSync(folder)) throw new Error(`${folder} is there already, and what was saved is never edited`);
  const { home, env, server, end } = await ownHome(2000);
  try {
    const looking = spawn(process.execPath, [PROGRAM, 'look', PROFILE, `${server.origin}/`, '--out', join(home, 'out')], { env, stdio: 'ignore' });
    const state = join(home, 'data', 'local', 'profiles', PROFILE, 'concierge.json');
    const turns = join(home, 'data', 'local', 'turns', PROFILE);
    const attached = () => existsSync(state) && (JSON.parse(readFileSync(state, 'utf8')) as { ws: string | null }).ws && existsSync(join(turns, 'held'));
    while (!attached()) {
      if (looking.exitCode !== null) throw new Error('the command ended before anything could be kept');
      await later(20);
    }
    mkdirSync(folder, { recursive: true });
    copyFileSync(state, join(folder, 'concierge.json'));
    copyFileSync(join(turns, 'held'), join(folder, 'ticket.json'));
    writeFileSync(join(folder, 'config.json'), `${JSON.stringify({ scripts: '~/concierge-scripts', profiles: { [PROFILE]: { window: true } } }, null, 2)}\n`);
    await new Promise((done) => looking.once('exit', done));
  } finally {
    await end();
  }
  console.log(`kept in ${resolve(folder)}`);
}

const [mode, folder] = process.argv.slice(2);
if (mode === 'demo' && (!folder || folder === '--window')) await demo(folder === '--window');
else if (mode === 'save' && folder) await save(folder);
else {
  console.error(USAGE);
  process.exitCode = 2;
}
