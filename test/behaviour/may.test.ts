// What a computer with `may` in its entry may ask, and what it may not.
import assert from 'node:assert/strict';
import test from 'node:test';
import { openTwo, type Two } from '../../sim/two.ts';
import { village } from '../../sim/worlds/village.ts';

const at = (path: string) => `${village.origin}${path}`;
const partner = `${village.elsewhere}/taken`;

const limit = (two: Two, may: unknown, key = 'may') => {
  two.laptop.computer.config = { ...two.laptop.computer.config as object, computers: { attic: { ssh: 'attic', profiles: ['garden'], [key]: may } } };
};
const reachedPartner = (two: Two) => two.laptop.computer.reached.filter((one) => one.address.startsWith(village.elsewhere) && one.navigation);

async function limited(may: unknown = { sites: [village.origin], scripts: { count: ['days', 'all'], idle: [] } }) {
  const two = await openTwo(village);
  limit(two, may);
  two.laptop.learn('count', async (tools) => {
    const { args, save } = tools as unknown as { args: Record<string, unknown>; save(name: string, data: unknown): Promise<unknown> };
    await save('n.txt', JSON.stringify(args));
  }, { about: 'Does: counts' });
  two.laptop.learn('idle', () => {});
  two.laptop.learn('secretly', () => {}, { about: 'Does: something the attic is not to know' });
  await two.serve();
  return two;
}

test('with may, the pages of its sites open as before, and what they load for themselves goes as in any browser', async () => {
  const two = await limited();
  const ran = await two.run('look', 'garden', at('/abroad'), '--out', 'kept');
  assert.equal(ran.code, 0, ran.err);
  assert.match(two.attic.files('kept')['page.txt']!, /Abroad/);
  assert.ok(two.laptop.computer.reached.some((one) => one.address === `${village.elsewhere}/picture`));
  assert.equal((await two.run('check', 'garden', at('/abroad'))).code, 0);
  assert.equal((await two.run('requests', 'garden', at('/tools'))).code, 0);
  assert.equal((await two.run('ask', 'garden', at('/'), at('/api/hours'))).code, 0);
  assert.equal((await two.run('look', 'garden', 'HTTP://Tools.Hollowmere.Example:80/abroad')).code, 0);
});

test('an address on no site ends with 2 before anything opens, however it is spelled', async () => {
  const two = await limited();
  const host = new URL(village.origin).host;
  for (const argv of [
    ['look', 'garden', partner],
    ['requests', 'garden', partner],
    ['check', 'garden', at('/'), partner],
    ['ask', 'garden', partner, at('/api/hours')],
    ['ask', 'garden', at('/'), partner],
    ['look', 'garden', `http://${host}:81/`],
    ['look', 'garden', `https://${host}/`],
    ['look', 'garden', village.origin.replace('//', '//someone@')],
    ['look', 'garden', village.elsewhere.replace('//', `//${host}@`)],
    ['look', 'garden', `http://${host}./`],
    ['look', 'garden', `http://${host}.partner.example/`],
    ['look', 'garden', village.sibling],
  ]) {
    const before = two.laptop.computer.reached.length;
    const ran = await two.run(...argv);
    assert.equal(ran.code, 2, `${argv.join(' ')}: ${ran.err}`);
    assert.match(ran.err, /is on no site that another computer was given.*this computer may open: http:\/\/tools\.hollowmere\.example/);
    assert.equal(/with a name or a password before its host/.test(ran.err), argv[2]!.includes('@'), ran.err);
    assert.equal(two.laptop.computer.reached.length, before, argv.join(' '));
  }
});

test('a page does not lead itself off the sites: by a redirect, a script of its own, a click or a redirect of a question', async () => {
  const two = await limited();
  for (const argv of [
    ['look', 'garden', at('/sends-on')],
    ['look', 'garden', at('/leads-on')],
    ['look', 'garden', at('/abroad'), '--click', 'Partner'],
    ['requests', 'garden', at('/abroad'), '--click', 'Partner'],
    ['check', 'garden', at('/sends-on')],
    ['ask', 'garden', at('/'), at('/api/hop')],
  ]) {
    const ran = await two.run(...argv);
    assert.equal(ran.code, 2, `${argv.join(' ')}: ${ran.err}`);
    assert.match(ran.err, /partner\.example\/taken is on no site/);
  }
  assert.deepEqual(two.laptop.computer.reached.filter((one) => one.address === partner), []);
  assert.deepEqual(reachedPartner(two), []);
});

test('a file of a page is fetched only from the sites', async () => {
  const two = await limited();
  two.laptop.computer.site = { ...village.site, routes: { ...village.site.routes,
    '/shared': { page: { title: 'Shared', elements: [{ link: 'Away', to: `${village.elsewhere}/list.csv` }, { link: 'Sent on', to: '/on.csv' }] } },
    '/on.csv': { redirect: `${village.elsewhere}/on.csv` } } };
  const ran = await two.run('look', 'garden', at('/shared'), '--files', '--out', 'kept');
  assert.equal(ran.code, 0, ran.err);
  assert.deepEqual(two.laptop.computer.reached.filter((one) => one.address.endsWith('.csv') && one.address.startsWith(village.elsewhere)), []);
  assert.match(two.attic.files('kept')['result.json']!, /list\.csv: .*is not asked/);
});

test('a star stands for the subdomains of a host, and a script is not held by the sites', async () => {
  const two = await limited({ sites: ['http://*.hollowmere.example'], scripts: { away: [] } });
  two.laptop.learn('away', async (tools) => { await (tools as { page: { goto(to: string): Promise<void> } }).page.goto(partner); });
  assert.equal((await two.run('look', 'garden', at('/'))).code, 0);
  assert.equal((await two.run('look', 'garden', 'http://hollowmere.example/')).code, 2);
  const ran = await two.run('run', 'garden', 'away');
  assert.equal(ran.code, 0, ran.err);
});

test('without sites in may, look, requests, check and ask end with 2', async () => {
  const two = await limited({ scripts: { idle: [] } });
  for (const argv of [['look', 'garden', at('/')], ['requests', 'garden', at('/')], ['check', 'garden', at('/')], ['ask', 'garden', at('/'), at('/api/hours')]]) {
    const ran = await two.run(...argv);
    assert.equal(ran.code, 2, ran.err);
    assert.match(ran.err, /names no "sites"/);
  }
  assert.equal((await two.run('run', 'garden', 'idle')).code, 0);
});

test('a named script takes the arguments that are named, and flags of Concierge as ever', async () => {
  const two = await limited();
  const ran = await two.run('run', 'garden', 'count', '--days=1', '--all', '--days', '2', '--most', '5', '--wait', '1', '--out', 'kept');
  assert.equal(ran.code, 0, ran.err);
  assert.deepEqual(JSON.parse(two.attic.files('kept')['n.txt']!), { days: '2', all: true });
});

test('another argument, a longer or shorter name and a script that is not named end with 2 and start nothing', async () => {
  const two = await limited();
  for (const argument of ['--day=1', '--dayss', '--Days=1', '--reads=x', '--other']) {
    const ran = await two.run('run', 'garden', 'count', '--days=1', argument);
    assert.equal(ran.code, 2, ran.err);
    assert.match(ran.err, argument.startsWith('--reads') ? /--reads is not for another computer/ : /it may give: --days, --all/);
  }
  assert.match((await two.run('run', 'garden', 'idle', '--days', '1')).err, /it may give: no argument/);
  const said = async (script: string) => {
    const ran = await two.run('run', 'garden', script);
    assert.equal(ran.code, 2);
    return ran.err.replaceAll(script, 'X');
  };
  assert.equal(await said('secretly'), await said('nowhere'));
  assert.equal(await said('secretly'), await said('constructor'));
  assert.match(await said('secretly'), /it may run: count, idle/);
  assert.deepEqual(two.laptop.computer.loaded, []);
});

test('scripts lists only the named ones', async () => {
  const two = await limited();
  const listed = await two.run('scripts', 'garden');
  assert.equal(listed.code, 0, listed.err);
  assert.match(listed.out, /count\n[\s\S]*idle/);
  assert.doesNotMatch(listed.out, /secretly|not to know/);
  limit(two, {});
  const none = await two.run('scripts', 'garden');
  assert.doesNotMatch(none.out, /count|idle|secretly/);
  assert.match(none.err, /no script that this computer may run/);
});

test('status on the asking computer says which commands, sites and scripts it may use', async () => {
  const two = await limited();
  const ran = await two.run('status');
  assert.equal(ran.code, 0, ran.err);
  assert.match(ran.out, /may use: garden; it may: look, requests, check and ask on http:\/\/tools\.hollowmere\.example; run and list count \(--days --all\), idle \(no argument\)/);
});

test('a may that cannot be read lets that computer ask nothing, and serve and status on both computers say why', async () => {
  for (const [may, why] of [
    [{ sites: 'http://tools.hollowmere.example' }, /"sites" is not a list/],
    [{ sites: ['*'] }, /"sites" holds "\*"/],
    [{ sites: [village.origin], script: {} }, /holds "script"/],
    [{ scripts: { count: true } }, /needs the list/],
    [{ scripts: { count: ['out'] } }, /flag of Concierge/],
    [null, /is not an object/],
  ] as [unknown, RegExp][]) {
    const two = await openTwo(village);
    limit(two, may);
    const serving = await two.serve();
    assert.match(serving.err, why);
    for (const argv of [['look', 'garden', at('/')], ['scripts', 'garden'], ['run', 'garden', 'mark', '--tag=a']]) {
      const ran = await two.run(...argv);
      assert.equal(ran.code, 2, ran.err);
      assert.match(ran.err, /lets this one ask nothing/);
      assert.match(ran.err, why);
    }
    const asked = await two.run('status');
    assert.equal(asked.code, 1, asked.out);
    assert.match(asked.out, why);
    const here = await two.laptop.start('status');
    await here.done;
    assert.match(here.out, why);
    assert.deepEqual(two.laptop.computer.opened, []);
  }
});

test('a changed config.json counts from the next ask, while serve runs', async () => {
  const two = await openTwo(village);
  await two.serve();
  assert.equal((await two.run('look', 'garden', partner)).code, 0);
  limit(two, { sites: [village.origin] });
  assert.equal((await two.run('look', 'garden', partner)).code, 2);
  limit(two, { sites: [village.elsewhere] });
  assert.equal((await two.run('look', 'garden', partner)).code, 0);
  assert.equal((await two.run('look', 'garden', at('/'))).code, 2);
});

test('a serve from before may, which hands no limits over, gets nothing done where config.json holds a may', async () => {
  const two = await openTwo(village);
  const old = async () => {
    const ran = await two.laptop.start('look', '--asked-from-far', 'garden', 'garden', at('/'));
    await ran.done;
    return ran;
  };
  assert.equal((await old()).code, 0);
  limit(two, { sites: [village.origin] });
  const ran = await old();
  assert.equal(ran.code, 2, ran.err);
  assert.match(ran.err, /start it anew/);
});

test('an old serve and the new program: what the asker sends is never read as a flag of serve', async () => {
  const two = await openTwo(village);
  limit(two, { scripts: {} });
  /** As the `serve` of 0.4 wrote it: no word of "may", and what the asker sends comes last. */
  const old = async (...sent: string[]) => {
    const ran = await two.laptop.start('run', '--asked-from-far', 'garden', 'garden', 'mark', ...sent, '--out=/made-up/far');
    await ran.done;
    return ran;
  };
  for (const sent of [['--asked-from-far-may=null'], ['--asked-from-far-may={"sites":null,"scripts":{"mark":[]}}'], ['--asked-from-far-may'], ['--asked-from-far=home'], ['--asked-from-far', 'home']]) {
    const ran = await old('--tag=a', ...sent);
    assert.equal(ran.code, 2, `${sent.join(' ')}: ${ran.err}`);
    assert.match(ran.err, /is for "serve" alone/);
  }
  assert.deepEqual(two.laptop.computer.loaded, []);
  assert.match((await old('--tag=a')).err, /start it anew/);
});

test('the flags of serve count only first, in the order in which serve writes them', async () => {
  const two = await openTwo(village);
  const may = '--asked-from-far-may=null';
  for (const argv of [
    ['look', 'garden', at('/'), '--asked-from-far', 'garden'],
    ['look', may, '--asked-from-far', 'garden', 'garden', at('/')],
    ['look', '--asked-from-far', 'garden', 'garden', may, at('/')],
    ['look', '--asked-from-far=garden', 'garden', at('/')],
    ['look', '--asked-from-far', 'garden', may, may, 'garden', at('/')],
  ]) {
    const ran = await two.laptop.start(...argv);
    await ran.done;
    assert.equal(ran.code, 2, `${argv.join(' ')}: ${ran.err}`);
  }
  assert.deepEqual(two.laptop.computer.opened, []);
});

test('while config.json cannot be read, no ask from another computer is done, and one that is just being saved gets a second look', async () => {
  const two = await openTwo(village);
  limit(two, { sites: [village.origin] });
  await two.serve();
  two.laptop.computer.broken = '/made-up/config.json is not valid JSON';
  const asked = async (...argv: string[]) => {
    const started = await two.attic.start(...argv);
    for (let turn = 0; turn < 10 && started.code === null; turn++) await two.later(200);
    await started.done;
    return started;
  };
  for (const argv of [['look', 'garden', at('/')], ['look', 'garden', partner], ['scripts', 'garden'], ['run', 'garden', 'mark', '--tag=a']]) {
    const ran = await asked(...argv);
    assert.equal(ran.code, 2, ran.err);
    assert.match(ran.err, /lets this one ask nothing while its config\.json cannot be read/);
  }
  const status = await asked('status');
  assert.equal(status.code, 1, status.out);
  assert.match(status.out, /cannot be read/);
  assert.deepEqual(two.laptop.computer.opened, []);
  const saving = await two.attic.start('look', 'garden', at('/'));
  two.laptop.computer.broken = null;
  for (let turn = 0; turn < 10 && saving.code === null; turn++) await two.later(200);
  assert.equal(saving.code, 0, saving.err);
});

test('a key that the entry of a computer does not know lets it ask nothing, and the key is named', async () => {
  for (const key of ['may ', 'restrict', 'profile', 'May']) {
    // With a `there` that can be read: without one such an entry is not connected at all.
    const two = await openTwo(village, { there: true });
    two.laptop.computer.config = { ...two.laptop.computer.config as object, computers: { attic: { ssh: 'attic', profiles: ['garden'], there: ['runs', 'attic'], [key]: { sites: [village.origin] } } } };
    const serving = await two.serve();
    assert.ok(serving.err.includes(`"${key}"`), serving.err);
    const ran = await two.run('look', 'garden', partner);
    assert.equal(ran.code, 2, ran.err);
    assert.match(ran.err, /lets this one ask nothing/);
    assert.ok(ran.err.includes(`"${key}"`), ran.err);
    assert.deepEqual(two.laptop.computer.opened, []);
  }
});

test('what was written before a refusal at the end does not go to the computer that asks', async () => {
  const two = await limited({ sites: [village.origin], scripts: { left: [] } });
  two.laptop.learn('left', async (tools) => {
    const { save, page } = tools as unknown as { save(name: string, data: unknown): Promise<unknown>; page: { goto(to: string): Promise<void> } };
    await save('n.txt', 'saved before');
    await page.goto('http://localhost/private');
  });
  const ran = await two.run('run', 'garden', 'left', '--out', 'kept');
  assert.equal(ran.code, 2, ran.err);
  assert.deepEqual(Object.keys(two.attic.files('kept')), ['result.json']);
  assert.match(two.attic.files('kept')['result.json']!, /"got": \[\]/);
});

async function framed() {
  const two = await limited();
  const theirs = `${village.sibling}/theirs`;
  two.laptop.computer.site = { ...village.site, routes: { ...village.site.routes,
    '/framed': { page: { title: 'Framed', elements: [{ text: 'Our own words' }, { frame: theirs, shown: true }, { frame: '/hours', shown: true, name: 'box' },
      { link: 'Show', to: `${village.sibling}/shown`, into: 'box' }] } },
    '/theirs': { page: { title: 'Theirs', elements: [{ text: 'Their words' }, { link: 'Their list', to: '/their.csv' }] } },
    '/shown': { page: { title: 'Shown', elements: [{ text: 'Shown words' }] } } } };
  return two;
}

test('look, requests and ask from afar name nothing of a frame of another site, and say that it is missing', async () => {
  const two = await framed();
  for (const argv of [
    ['look', 'garden', at('/framed'), '--files'],
    ['requests', 'garden', at('/framed')],
    ['ask', 'garden', at('/framed'), at('/api/hours')],
  ]) {
    const ran = await two.run(...argv, '--out', argv[0]!);
    assert.equal(ran.code, 0, ran.err);
    const files = two.attic.files(argv[0]!);
    // The page's own HTML says where its frames are; what a frame asks is not listed.
    const all = argv[0] === 'requests'
      ? JSON.stringify((JSON.parse(files['requests.json']!) as { address: string }[]).map((one) => one.address)) + files['result.json']
      : ran.out + ran.err + Object.values(files).join('');
    assert.doesNotMatch(all, /api\.hollowmere|Their|their\.csv/, argv[0]);
    assert.match(files['result.json']!, /of a frame of another site/, argv[0]);
  }
  assert.match(two.attic.files('look')['page.txt']!, /Our own words[\s\S]*Open on Tuesdays/);
});

test('a frame that a click leads off the sites is held as the page itself is', async () => {
  const two = await framed();
  for (const argv of [['look', 'garden', at('/framed'), '--click', 'Show'], ['requests', 'garden', at('/framed'), '--click', 'Show']]) {
    const ran = await two.run(...argv, '--out', argv[0]!);
    assert.equal(ran.code, 2, ran.err);
    assert.match(ran.err, /\/shown is on no site/);
    assert.doesNotMatch(Object.values(two.attic.files(argv[0]!)).join(''), /Shown words/);
  }
  assert.deepEqual(two.laptop.computer.reached.filter((one) => one.address.endsWith('/shown')), []);
});
