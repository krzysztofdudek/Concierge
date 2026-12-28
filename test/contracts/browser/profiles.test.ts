import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { makePace } from '../../../sim/pace.ts';
import { simulatedProfiles } from '../../../sim/ports/browser/profiles.ts';
import { makeComputer } from '../../../sim/ports/computer.ts';
import { village } from '../../../sim/worlds/village.ts';
import { diskProfiles } from '../../../src/browser/adapters/profiles/disk.ts';
import type { Profiles } from '../../../src/browser/ports/profiles.ts';
import saved from '../../saved-worlds/0.1.0/config.json' with { type: 'json' };
import { scratch } from '../../driver/real.ts';

function contract(side: string, make: (t: TestContext, config?: unknown) => Profiles) {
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
}

contract('simulated', (_t, config) => {
  const computer = makeComputer({ pace: makePace(), site: village.site, origin: village.origin, elsewhere: village.elsewhere, now: 0 });
  computer.config = config;
  return simulatedProfiles(computer, 1);
});

function real(home: string, config?: unknown) {
  if (config) {
    mkdirSync(join(home, 'config'));
    writeFileSync(join(home, 'config', 'config.json'), JSON.stringify(config));
  }
  return diskProfiles(home);
}
contract('real', (t, config) => real(scratch(t), config));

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

test('real profiles: a configuration that is not JSON is named with its path', async (t) => {
  const home = scratch(t);
  mkdirSync(join(home, 'config'));
  writeFileSync(join(home, 'config', 'config.json'), '{ "scripts": ');
  await assert.rejects(diskProfiles(home).keepsWindow('p'), { message: /config\/config\.json is not valid JSON/ });
});
