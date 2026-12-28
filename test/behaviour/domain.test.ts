import assert from 'node:assert/strict';
import test from 'node:test';
import { judge, refusalOf } from '../../src/browser/domain/answer.ts';
import { RETRY_MS, retryMs } from '../../src/browser/domain/pace.ts';
import { namesFolder } from '../../src/browser/domain/profile.ts';
import { parseAbout } from '../../src/scripts/domain/about.ts';
import { safeHtml, safeText, safeUrl, sitesOnly } from '../../src/shared/domain/secrets.ts';
import { isSignInUrl } from '../../src/shared/domain/signin.ts';
import { isZombie } from '../../src/browser/domain/profile.ts';
import { carried, unmarked } from '../../src/shared/domain/environment.ts';

test('tells a sign-in page from another', () => {
  for (const url of ['https://a.example/login', 'https://a.example/users/sign_in?next=1', 'https://a.example/adfs/ls', 'https://accounts.google.com/v3/x', 'https://a.example/oauth2/v2.0/authorize?x=1', 'https://a.example/login.php']) {
    assert.equal(isSignInUrl(url), true, url);
  }
  for (const url of ['https://a.example/', 'https://a.example/blog/logins-explained', 'https://a.example/?next=/login', 'about:blank']) {
    assert.equal(isSignInUrl(url), false, url);
  }
});

test('of a Retry-After that came more than once the longest wait counts', () => {
  assert.equal(retryMs('120, 120', 0), 120_000);
  assert.equal(retryMs('30, 600', 0), 600_000);
  assert.equal(retryMs('Thu, 01 Jan 1970 00:02:00 GMT', 0), 120_000);
  assert.equal(retryMs('Thu, 01 Jan 1970 00:02:00 GMT, Thu, 01 Jan 1970 00:03:00 GMT', 0), 180_000);
  assert.equal(retryMs('60, Thursday, 01-Jan-70 00:02:00 GMT', 0), 120_000);
  assert.equal(retryMs('soon, soon', 0), RETRY_MS);
});

test('a refusal is a refusal, and signed out is not one', () => {
  const page = 'https://a.example/x';
  for (const status of [401, 403, 429]) assert.equal(judge(page, page, status)?.refused, 'refused');
  const moved = judge(page, 'https://a.example/login?t=abc', 200);
  assert.equal(moved?.refused, 'signed-out');
  assert.doesNotMatch(moved?.why ?? '', /abc/);
  assert.equal(judge('https://a.example/login', 'https://a.example/login', 401)?.refused, 'signed-out');
  assert.equal(refusalOf(200, null, 'https://a.example/captcha/1'), 'a captcha');
  assert.equal(refusalOf(404, null, 'https://a.example/'), null);
  assert.equal(judge('https://a.example/login', 'https://a.example/login', 200), null);
});

test('secrets do not get into what is printed', () => {
  assert.equal(safeUrl('https://u:p@a.example/login?ticket=abc#x'), 'https://a.example/login');
  assert.equal(safeUrl('https://a.example/api?page=2&access_token=abc'), 'https://a.example/api?page=2&access_token=REDACTED');
  assert.doesNotMatch(safeText('at https://a.example/x?sig=zzz123, Bearer abcdefgh12345 {"csrfToken":"q1w2e3"}'), /zzz123|abcdefgh|q1w2e3/);
  assert.doesNotMatch(safeHtml('<input type="hidden" value="s3cr3t"><script>var t="s3cr3t"</script>'), /s3cr3t/);
  assert.doesNotMatch(safeHtml('<button onclick="send({&quot;password&quot;:&quot;s3cr3t&quot;})">Go</button>'), /s3cr3t/);
});

test('a secret in JSON goes whole, by its name, also in an escaped address', () => {
  for (const json of ['{"token":{"value":"abc"}}', '{"tokens":["abc"]}', '{"a":{"sessionKey":"abc"}}', '[{"signature":"abc"}]', '{"next":"https:\\/\\/a.example\\/x?ticket=abc"}', '{"SAMLResponse":"abc"}']) {
    assert.doesNotMatch(safeText(json), /abc/, json);
  }
});

test('ordinary words stay as they are', () => {
  for (const text of ['https://a.example/books?author=bob', 'Secretary: Jane', 'https://a.example/x?a=1&amp;b=2', 'Enter your password here. Basic information follows.', '{"author":"bob","keyboard":"qwerty"}']) {
    assert.equal(safeText(text), text);
  }
});

test('a process is known by its whole profile folder', () => {
  assert.equal(namesFolder('chrome --user-data-dir=/p/a --headless', '/p/a'), true);
  assert.equal(namesFolder('chrome --user-data-dir=/p/a', '/p/a'), true);
  assert.equal(namesFolder('chrome --user-data-dir=/p/a-b --headless', '/p/a'), false);
});

test('a script is described by its About.md', () => {
  assert.deepEqual(parseAbout('# Title\n\n**Does:** saves quotes.\n\n**Page:** https://a.example/s, a site.\n'), { does: 'saves quotes.', page: 'https://a.example/s, a site.' });
  assert.deepEqual(parseAbout('# Title\nReads https://a.example/s daily.\n'), { does: 'Reads https://a.example/s daily.', page: 'https://a.example/s' });
});

test('what Concierge starts gets the names it needs, those of a desktop on Linux only, and no other', () => {
  const env = { HOME: 'h', LC_TIME: 'C', NO_PROXY: 'x', DISPLAY: ':0', XDG_DATA_HOME: 'd', AGENT_SESSION_ID: 'mark', LC_AGENT_MARK: 'mark', LANGUAGE: 'pl', SSH_AUTH_SOCK: 's', USER: undefined };
  assert.deepEqual(Object.keys(carried(env, false)), ['HOME', 'LC_TIME', 'NO_PROXY']);
  assert.deepEqual(Object.keys(carried(env, true)), ['HOME', 'LC_TIME', 'NO_PROXY', 'DISPLAY', 'XDG_DATA_HOME']);
  assert.deepEqual(Object.keys(carried(env, false, ['SSH_AUTH_SOCK'])), ['HOME', 'LC_TIME', 'NO_PROXY', 'SSH_AUTH_SOCK']);
  const desktop = { XMODIFIERS: 'x', GTK_IM_MODULE: 'g', QT_IM_MODULE: 'q', PULSE_SERVER: 'p', FONTCONFIG_PATH: 'f', LD_LIBRARY_PATH: 'l' };
  assert.deepEqual(Object.keys(carried(desktop, true)), Object.keys(desktop));
  assert.deepEqual(Object.keys(carried(desktop, false)), []);
});

test('a process that ended and that nobody reaps does not count as running', () => {
  assert.equal(isZombie('42 (a (odd) name) Z 1 42'), true);
  assert.equal(isZombie('42 (chrome) S 1 42'), false);
});

test('the program of the person gets their environment, without what a session of an agent left there', () => {
  const env = { API_TOKEN: 't', XDG_SESSION_ID: '1', SSH_AGENT_PID: '2', AGENT_SESSION_ID: 'm', OTHER_THREAD_ID: 'm', AI_AGENT: 'm', LC_AGENT_MARK: 'm', USER: undefined };
  assert.deepEqual(Object.keys(unmarked(env)), ['API_TOKEN', 'XDG_SESSION_ID', 'SSH_AGENT_PID']);
});

test('a quiet profile is told the site alone, whatever stands in the rest of an address', () => {
  for (const address of ['https://a.example/Ada_(person)', 'https://a.example/x?filter[name]=Ada', "https://a.example/O'Brien", 'https://a.example/(Ada)']) {
    assert.equal(sitesOnly(`asked ${address} now`), 'asked https://a.example now', address);
  }
  assert.equal(sitesOnly('<a href="https://example.com/Ada">: https://example.com/Ada, then'), '<a href="https://example.com">: https://example.com, then');
});
