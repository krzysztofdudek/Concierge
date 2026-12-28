import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { makePace } from '../../../sim/pace.ts';
import { simulatedProfiles } from '../../../sim/ports/browser/profiles.ts';
import { makeComputer } from '../../../sim/ports/computer.ts';
import { village } from '../../../sim/worlds/village.ts';
import { asItIs } from '../../../src/shared/domain/secrets.ts';
import { diskProfiles } from '../../../src/browser/adapters/profiles/disk.ts';
import type { Profiles } from '../../../src/browser/ports/profiles.ts';
import saved from '../../saved-worlds/0.1.0/config.json' with { type: 'json' };
import { scratch } from '../../driver/real.ts';

function contract(side: string, make: (t: TestContext, config?: unknown) => Profiles, reasons: (profiles: Profiles, name: string) => string[]) {
  test(`${side} profiles: the reason of a failure is kept for its profile, the last twenty, until the profile is set aside`, async (t) => {
    const profiles = make(t);
    for (const name of ['a', 'b']) await profiles.add(name);
    assert.match(await profiles.keepWhy('a', 1000, asItIs('first')), /data\/local\/why\/a\/[^/]+$/);
    await profiles.keepWhy('b', 1000, asItIs('of b'));
    for (let n = 2; n <= 22; n++) await profiles.keepWhy('a', 1000 + n, asItIs(`number ${n}`));
    const kept = reasons(profiles, 'a');
    assert.equal(kept.length, 20);
    assert.deepEqual([kept[0]!.trim(), kept.at(-1)!.trim(), reasons(profiles, 'b').length], ['number 3', 'number 22', 1]);
    await profiles.setAside('a');
    assert.deepEqual([reasons(profiles, 'a'), reasons(profiles, 'b').length], [[], 1]);
  });
  test(`${side} profiles: those that are made are listed, and making one again changes nothing`, async (t) => {
    const profiles = make(t);
    assert.deepEqual(await profiles.list(), []);
    assert.equal(await profiles.has('b'), false);
    for (const name of ['b', 'a', 'b']) await profiles.add(name);
    assert.deepEqual(await profiles.list(), ['a', 'b']);
    assert.equal(await profiles.has('b'), true);
  });
  test(`${side} profiles: what version 0.1.0 wrote into the configuration says who keeps a window`, async (t) => {
    const profiles = make(t, saved);
    assert.equal(await profiles.keepsWindow('home'), true);
    assert.equal(await profiles.keepsWindow('work'), false);
  });
  test(`${side} profiles: the language is the one of the configuration, and none without it`, async (t) => {
    assert.equal(await make(t).language(), null);
    assert.equal(await make(t, { language: 'pl' }).language(), 'pl');
  });
  test(`${side} profiles: a scripts folder of its own is said as the settings write it`, async (t) => {
    const profiles = make(t, { profiles: { apart: { scripts: '~/apart' } } });
    assert.equal(await profiles.ownScripts('apart'), '~/apart');
    assert.equal(await profiles.ownScripts('home'), null);
  });
  test(`${side} profiles: only one that the configuration calls quiet is quiet`, async (t) => {
    const profiles = make(t, { profiles: { a: { quiet: true }, b: { quiet: 'yes' } } });
    assert.deepEqual([await profiles.quiet('a'), await profiles.quiet('b'), await profiles.quiet('c'), await make(t).quiet('a')], [true, false, false, false]);
  });
  test(`${side} profiles: a new one has no sign-in until one ended there`, async (t) => {
    const profiles = make(t);
    await profiles.add('a');
    assert.equal(await profiles.signedIn('a'), false);
    await profiles.noteSignIn('a');
    await profiles.add('a');
    assert.equal(await profiles.signedIn('a'), true);
    await profiles.noteSignIn('gone');
    assert.equal(await profiles.has('gone'), false);
    assert.equal(await profiles.trouble(), null);
  });
  test(`${side} profiles: one set aside is no profile until it is erased, and a new one of its name is another`, async (t) => {
    const profiles = make(t);
    for (const name of ['a', 'b']) await profiles.add(name);
    assert.equal(await profiles.setAside('a'), null);
    assert.deepEqual([await profiles.list(), await profiles.has('a'), await profiles.leftovers()], [['b'], false, ['a']]);
    await profiles.add('a');
    await profiles.setAside('a');
    await profiles.add('a');
    await profiles.erase('a');
    assert.deepEqual([await profiles.list(), await profiles.leftovers()], [['a', 'b'], []]);
  });
  test(`${side} profiles: the settings of one leave the configuration, and those of others stay`, async (t) => {
    const profiles = make(t, saved);
    await profiles.dropSettings('home');
    await profiles.dropSettings('work');
    assert.equal(await profiles.keepsWindow('home'), false);
  });
  test(`${side} profiles: the settings of two that are dropped at once are both gone`, async (t) => {
    const profiles = make(t, { profiles: { a: { window: true }, b: { window: true } } });
    await Promise.all([profiles.dropSettings('a'), profiles.dropSettings('b')]);
    assert.deepEqual([await profiles.keepsWindow('a'), await profiles.keepsWindow('b')], [false, false]);
  });
}

const sides = new Map<Profiles, (name: string) => string[]>();
contract('simulated', (_t, config) => {
  const computer = makeComputer({ pace: makePace(), site: village.site, origin: village.origin, elsewhere: village.elsewhere, sibling: village.sibling, now: 0 });
  computer.config = config;
  const profiles = simulatedProfiles(computer, 1);
  sides.set(profiles, (name) => computer.why.get(name) ?? []);
  return profiles;
}, (profiles, name) => sides.get(profiles)!(name));

function real(home: string, config?: unknown) {
  if (config) {
    mkdirSync(join(home, 'config'));
    writeFileSync(join(home, 'config', 'config.json'), JSON.stringify(config));
  }
  return diskProfiles(home);
}
// The mark for Time Machine has tests of its own, below. What says nothing of it starts no program for it.
const unmarked = (home: string) => diskProfiles(home, { timeMachine: null });
contract('real', (t, config) => {
  const home = scratch(t);
  real(home, config);
  const profiles = unmarked(home);
  sides.set(profiles, (name) => {
    const folder = join(home, 'data', 'local', 'why', name);
    if (!existsSync(folder)) return [];
    assert.equal(statSync(folder).mode & 0o777, 0o700);
    return readdirSync(folder).sort().map((file) => readFileSync(join(folder, file), 'utf8'));
  });
  return profiles;
}, (profiles, name) => sides.get(profiles)!(name));

test('real profiles: the folder is closed to others and marked for backup programs to leave out', async (t) => {
  const home = scratch(t);
  await real(home).add('p');
  const local = join(home, 'data', 'local');
  assert.equal(statSync(join(local, 'profiles', 'p')).mode & 0o777, 0o700);
  assert.match(readFileSync(join(local, 'CACHEDIR.TAG'), 'utf8'), /^Signature: 8a477f597d28d172789f06886806bc55/);
  if (process.platform === 'darwin') assert.match(execFileSync('xattr', [local], { encoding: 'utf8' }), /com_apple_backup_excludeItem/);
});

test('real profiles: using a profile closes it to others again, and marks what lost its mark', async (t) => {
  const home = scratch(t);
  const profiles = real(home);
  await profiles.add('p');
  const local = join(home, 'data', 'local');
  chmodSync(join(local, 'profiles', 'p'), 0o755);
  rmSync(join(local, 'CACHEDIR.TAG'));
  assert.equal(await profiles.mend('p'), null);
  assert.equal(statSync(join(local, 'profiles', 'p')).mode & 0o777, 0o700);
  assert.match(readFileSync(join(local, 'CACHEDIR.TAG'), 'utf8'), /^Signature/);
});

test('real profiles: a mark for Time Machine that cannot be set is told and fails nothing', async (t) => {
  const home = scratch(t);
  const profiles = diskProfiles(home, { timeMachine: join(home, 'no-such-program') });
  assert.match(await profiles.add('p') ?? '', /Time Machine was not told to leave out .*local/);
  assert.equal(await profiles.has('p'), true);
});

test('real profiles: a link is taken away and what it points to is left', async (t) => {
  const home = scratch(t);
  const profiles = unmarked(home);
  await profiles.add('p');
  const elsewhere = scratch(t);
  writeFileSync(join(elsewhere, 'Cookies'), 'kept');
  const root = join(home, 'data', 'local', 'profiles');
  symlinkSync(elsewhere, join(root, 'linked'));
  symlinkSync(elsewhere, join(root, 'p', 'inside'));
  assert.equal(await profiles.setAside('linked'), elsewhere);
  await profiles.erase('linked');
  await profiles.setAside('p');
  await profiles.erase('p');
  assert.deepEqual([readdirSync(root), readFileSync(join(elsewhere, 'Cookies'), 'utf8')], [[], 'kept']);
});

test('real profiles: what cannot be erased is named and stays set aside', async (t) => {
  const home = scratch(t);
  const profiles = unmarked(home);
  await profiles.add('p');
  mkdirSync(join(home, 'data', 'local', 'profiles', 'p', 'shut'));
  writeFileSync(join(home, 'data', 'local', 'profiles', 'p', 'shut', 'kept'), '');
  chmodSync(join(home, 'data', 'local', 'profiles', 'p', 'shut'), 0o500);
  await profiles.setAside('p');
  const shut = join(home, 'data', 'local', 'profiles', '.forgotten-p.1', 'shut');
  t.after(() => existsSync(shut) && chmodSync(shut, 0o700));
  // An administrator may delete there all the same.
  if (process.getuid?.() === 0) return;
  assert.match(await profiles.erase('p') ?? '', /\.forgotten-p\.1 cannot be erased/);
  assert.deepEqual(await profiles.leftovers(), ['p']);
  chmodSync(shut, 0o700);
  assert.equal(await profiles.erase('p'), null);
});

test('real profiles: the line of a profile goes, and the file keeps its form, its rights and the link to it', async (t) => {
  const home = scratch(t);
  const kept = join(scratch(t), 'mine.json');
  writeFileSync(kept, '{ "scripts": "s",\n  "profiles": { "a": {}, "b": {} } }\n', { mode: 0o640 });
  mkdirSync(join(home, 'config'));
  symlinkSync(kept, join(home, 'config', 'config.json'));
  await diskProfiles(home).dropSettings('a');
  assert.equal(readFileSync(join(home, 'config', 'config.json'), 'utf8'), '{ "scripts": "s",\n  "profiles": { "b": {} } }\n');
  assert.deepEqual([lstatSync(join(home, 'config', 'config.json')).isSymbolicLink(), statSync(kept).mode & 0o777], [true, 0o640]);
});

test('real profiles: while another holds the settings, none of their lines is dropped', async (t) => {
  const home = scratch(t);
  const file = join(home, 'config', 'config.json');
  const profiles = diskProfiles(home, { lockWaitMs: 0 });
  real(home, { profiles: { a: {} } });
  mkdirSync(join(home, 'data', 'local'), { recursive: true });
  const { DatabaseSync } = await import('node:sqlite');
  const other = new DatabaseSync(join(home, 'data', 'local', 'settings.lock'));
  t.after(() => other.close());
  other.exec('BEGIN EXCLUSIVE');
  await assert.rejects(profiles.dropSettings('a'), /locked/);
  assert.match(readFileSync(file, 'utf8'), /"a"/);
  other.exec('ROLLBACK');
  await profiles.dropSettings('a');
  assert.doesNotMatch(readFileSync(file, 'utf8'), /"a"/);
});

test('real profiles: broken settings and a folder that cannot be written are named, and nothing is changed', async (t) => {
  const home = scratch(t);
  const profiles = unmarked(home);
  assert.equal(await profiles.trouble(), null);
  assert.deepEqual(readdirSync(home), []);
  await profiles.add('p');
  const folder = join(home, 'data', 'local', 'profiles', 'p');
  chmodSync(folder, 0o500);
  // An administrator may write there all the same.
  if (process.getuid?.() !== 0) assert.match(await profiles.trouble() ?? '', /profiles\/p cannot be written/);
  assert.equal(statSync(folder).mode & 0o777, 0o500);
  chmodSync(folder, 0o700);
  mkdirSync(join(home, 'config'));
  writeFileSync(join(home, 'config', 'config.json'), '{ "scripts": ');
  assert.match(await profiles.trouble() ?? '', /config\.json is not valid JSON: mend it/);
});

test('real profiles: a configuration that is not JSON is named with its path', async (t) => {
  const home = scratch(t);
  mkdirSync(join(home, 'config'));
  writeFileSync(join(home, 'config', 'config.json'), '{ "scripts": ');
  await assert.rejects(diskProfiles(home).keepsWindow('p'), { message: /config\/config\.json is not valid JSON/ });
});
