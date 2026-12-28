import assert from 'node:assert/strict';
import test from 'node:test';
import { openWorld, type World } from '../../sim/world.ts';
import { village } from '../../sim/worlds/village.ts';

const at = (path: string) => `${village.origin}${path}`;
const open = () => openWorld({ description: village });
const json = (world: World, folder: string, file = 'result.json') => JSON.parse(world.files(folder)[file]!);
const posted = (world: World) => world.computer.reached.filter((one) => one.method === 'POST' && one.address.endsWith('/api/search')).length;

async function signedIn() {
  const world = await open();
  const signIn = await world.start('sign-in', 'home', at('/sign-in'));
  await world.move({ signIn: 'home' });
  await world.move({ closeWindow: 'home' });
  assert.equal(await signIn.done, 0, signIn.err);
  return world;
}

test('two commands at once start one browser; it outlives them and no tab is left', async () => {
  const world = await open();
  const [first, second] = [await world.start('look', 'home', at('/')), await world.start('look', 'home', at('/'))];
  assert.deepEqual([await first.done, await second.done], [0, 0]);
  const [browser] = world.browsers('home');
  assert.equal((await world.run('look', 'home', at('/'))).code, 0);
  assert.deepEqual(world.browsers('home'), [browser]);
  assert.equal(world.tabs(), 0);
});

test('a session cookie survives closing the browser, and a killed browser is replaced', async () => {
  const world = await signedIn();
  assert.equal((await world.run('close', 'home')).code, 0);
  assert.equal(world.browsers('home').length, 0);
  assert.match((await world.run('look', 'home', at('/'))).out, /You are known here/);
  const [{ pid } = { pid: 0 }] = world.browsers('home');
  await world.move({ killBrowser: 'home' });
  const again = await world.run('look', 'home', at('/'));
  assert.equal(again.code, 0, again.err);
  assert.notEqual(world.browsers('home')[0]?.pid, pid);
});

test('signed out is a sign-in address or a password field, and the link is not printed', async () => {
  const world = await open();
  const checked = await world.run('check', 'home', at('/'), at('/loans'), at('/members'));
  assert.equal(checked.code, 3, checked.err);
  assert.match(checked.out, /signed in .*\.example\/ {2}Hollowmere/);
  assert.match(checked.out, /signed out .*\/loans {2}-> .*\/sign-in/);
  assert.match(checked.out, /signed out .*\/members/);
  assert.doesNotMatch(checked.out + checked.err, /ticket-9304/);
});

test('look shows the text as it is, with the frames a person sees', async () => {
  const world = await open();
  const { out } = await world.run('look', 'home', at('/'));
  assert.match(out, /password: borrow-a-saw \?ticket=abc/);
  assert.match(out, /Open on Tuesdays/);
  assert.doesNotMatch(out, /under the pot/);
});

test('a click that would send is held back, unless it only reads', async () => {
  const world = await open();
  const held = await world.run('look', 'home', at('/search'), '--click', 'Search', '--out', 'held');
  assert.equal(held.code, 1, held.err);
  assert.match(held.err, /held back.*POST .*\/api\/search/);
  assert.equal(posted(world), 0);
  assert.match(json(world, 'held').missing[0], /held back/);
  const read = await world.run('look', 'home', at('/search'), '--click', 'Search', '--reads', '/api/search');
  assert.equal(read.code, 0, read.err);
  assert.equal(posted(world), 1);
  const twice = await world.run('look', 'home', at('/'), '--click=Search', '--click', 'Closed shelf', '--reads=/api/search', '--wait', '2');
  assert.equal(twice.code, 4, twice.err);
});

test('a refusal after a click is noticed', async () => {
  const world = await open();
  assert.equal((await world.run('look', 'home', at('/search'), '--click', 'Closed shelf')).code, 4);
});

test('a 429 of the page\'s own request ends the command, a 403 is named as missing', async () => {
  const world = await open();
  assert.equal((await world.run('look', 'home', at('/busy'))).code, 4);
  const shrugged = await world.run('look', 'home', at('/shrug'), '--out', 'shrug');
  assert.equal(shrugged.code, 0, shrugged.err);
  assert.match(json(world, 'shrug').missing.join(), /\/api\/locked answered 403/);
});

test('requests finds what the page, its worker and its scrolling ask for, and what a click would send', async () => {
  const world = await open();
  const listed = await world.run('requests', 'home', at('/tools'));
  assert.equal(listed.code, 0, listed.err);
  assert.match(listed.out, /GET 200 application\/json .*\/api\/tools\?page=1/);
  assert.match(listed.out, /headers: .*x-tool-key/);
  assert.match(listed.out, /\/api\/hours/);
  assert.match(listed.out, /\/api\/tools\?page=2/);
  const held = await world.run('requests', 'home', at('/search'), '--click', 'Search');
  assert.equal(held.code, 0, held.err);
  assert.match(held.out, /POST held back .*\/api\/search/);
  assert.match(held.out, /body: .*"q":"ladder"/);
  assert.equal(posted(world), 0);
});

test('look --files saves what the page links to, and names what did not come', async () => {
  const world = await signedIn();
  const looked = await world.run('look', 'home', at('/files'), '--files', '--out', 'files');
  assert.equal(looked.code, 0, looked.err);
  const files = world.files('files');
  assert.equal(files['catalogue.csv'], 'tool,count\nladder,2\n');
  assert.equal(files['catalogue-2.csv'], 'tool,count\nladder,1\n');
  assert.match(json(world, 'files').missing.join(), /gone\.pdf.*404/);
});

test('a look that was refused, or that a defect stopped, leaves result.json', async () => {
  const world = await open();
  assert.equal((await world.run('look', 'home', at('/refused'), '--out', 'refused')).code, 4);
  assert.match(json(world, 'refused').missing[0], /refused/);
  world.computer.faults.add('open');
  const broken = await world.run('look', 'home', at('/'), '--out', 'broken');
  assert.equal(broken.code, 1);
  assert.match(broken.err, /open broke/);
  assert.match(json(world, 'broken').missing[0], /open broke/);
});

test('a second command waits no longer than asked, and says for whom', async () => {
  const world = await open();
  await world.hold('open');
  const first = await world.start('look', 'home', at('/'));
  await world.reached('open');
  const busy = await world.run('look', 'home', at('/'), '--wait', '0');
  assert.equal(busy.code, 75, busy.err);
  assert.match(busy.err, /look/);
  assert.equal(world.computer.queues.get('home')?.length, 1, 'the one that gave up leaves no ticket');
  await world.release('open');
  assert.equal(await first.done, 0);
});

test('a command line that is wrong ends with 2 and does nothing', async () => {
  const world = await open();
  for (const wrong of [['nope'], ['look', 'home'], ['look', 'home', 'not-an-address'], ['look', 'home', at('/'), '--fast'], ['forget'], ['check', 'home', at('/'), '--wait']]) {
    assert.equal((await world.run(...wrong)).code, 2, wrong.join(' '));
  }
  assert.equal(world.browsers('home').length, 0);
  for (const help of [[], ['help']]) assert.match((await world.run(...help)).out, /sign-in \[<profile>\]/);
});

test('a picture that does not come in three minutes is named as missing, and the text is kept', async () => {
  const world = await open();
  world.hold('picture');
  const looking = await world.start('look', 'home', at('/'), '--picture', '--out', 'page');
  await world.reached('picture');
  await world.move({ later: 179_000 });
  assert.equal(looking.code, null);
  await world.move({ later: 1_000 });
  assert.equal(looking.code, 1, looking.err);
  assert.match(world.files('page')['page.txt']!, /Welcome/);
  assert.match(json(world, 'page').missing[0], /^the picture did not come/);
});

test('the language of config.json is the one a page sees', async () => {
  const world = await open();
  assert.match((await world.run('look', 'home', at('/seen'))).out, /language: en-GB;/);
  await world.run('close', 'home');
  world.computer.config = { language: 'pl' };
  assert.match((await world.run('look', 'home', at('/seen'))).out, /language: pl;/);
});

test('only http and https are addresses: on the command line, in call, for the files of look and where a page leads', async () => {
  const world = await open();
  for (const address of ['file:///made-up/notes.txt', 'data:text/plain,x', 'ftp://files.hollowmere.example/a']) {
    for (const command of ['look', 'requests', 'check', 'sign-in']) {
      const ran = await world.run(command, 'home', address);
      assert.equal(ran.code, 2, `${command} ${address}: ${ran.err}`);
    }
  }
  assert.equal(world.browsers('home').length, 0);
  world.learn('peek', async (tools) => {
    const { page, call } = tools as unknown as { page: { goto(address: string): Promise<unknown> }; call(address: string): Promise<unknown> };
    await page.goto(at('/'));
    await call('file:///made-up/notes.txt');
  });
  const peeked = await world.run('run', 'home', 'peek');
  assert.equal(peeked.code, 2, peeked.err);
  const led = await world.run('look', 'home', at('/odd'), '--click', 'Written here');
  assert.equal(led.code, 2, led.err);
  assert.equal(led.out, '');
  const files = await world.run('look', 'home', at('/odd'), '--files', '--out', 'odd');
  assert.equal(files.code, 0, files.err);
  assert.equal(world.files('odd')['files.json']!.trim(), '[]');
});
