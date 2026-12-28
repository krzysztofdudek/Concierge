import { isSignInUrl } from './signin.ts';

/** What may be printed or saved. Only this file makes one. */
export type Safe<T extends string | Uint8Array = string> = T & { readonly safe: unique symbol };

const HIDDEN = 'REDACTED';
const WORDS = new Set(['token', 'secret', 'password', 'passwd', 'pwd', 'auth', 'authorization', 'authenticity', 'signature', 'sig', 'session', 'sid', 'jwt', 'apikey', 'credential', 'cookie', 'ticket', 'saml', 'csrf', 'xsrf', 'nonce']);
const ENDINGS = /(token|sessionid|sessid|secret|password|apikey|signature)s?$/;
const WHOLE = new Set(['key', 'code', 'state']);
const PAIRS = /\b(api|private|access|secret) keys?\b/;
const OPAQUE = /^(?=.*\d)(?=.*[a-z])(?=.*[A-Z])[A-Za-z0-9_\-+/=.%~]{32,}$/;

// By whole parts of a name: `sessionKey` is a secret, `author` and `secretary` are not.
export function isSecretName(name: string): boolean {
  const parts = String(name).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[^A-Za-z]+/).filter(Boolean).map((part) => part.toLowerCase());
  if (parts.length === 1 && WHOLE.has(parts[0])) return true;
  return PAIRS.test(parts.join(' ')) || parts.some((part) => WORDS.has(part) || WORDS.has(part.replace(/s$/, '')) || ENDINGS.test(part));
}

const decoded = (text: string): string => { try { return decodeURIComponent(text); } catch { return text; /* not encoded after all */ } };

// Pair by pair on the text itself, so that what is not a secret is not rewritten.
function cleanQuery(query: string): string {
  return query.split(/(&amp;|&)/).map((pair) => {
    const at = pair.indexOf('=');
    if (at < 0) return pair;
    const name = pair.slice(0, at);
    const value = pair.slice(at + 1);
    return value && (isSecretName(decoded(name)) || OPAQUE.test(value)) ? `${name}=${HIDDEN}` : pair;
  }).join('');
}

function cleanUrl(address: string): string {
  const text = String(address);
  if (/^(data|blob):/i.test(text)) return `${text.slice(0, 5)}...`;
  const [, scheme = '', rest, query = '', hash = ''] = /^([a-z][a-z0-9+.-]*:\/\/)?([^?#]*)(\?[^#]*)?(#[\s\S]*)?$/i.exec(text) ?? [null, '', text];
  const path = (scheme ? rest.replace(/^[^/]*@/, '') : rest)
    .split('/').map((part) => (OPAQUE.test(part) && !part.includes('.') ? HIDDEN : part)).join('/');
  if (isSignInUrl(scheme + path)) return scheme + path;
  return scheme + path + (query && `?${cleanQuery(query.slice(1))}`) + (hash!.includes('=') ? '' : hash);
}

function cleanString(text: string): string {
  // A string written inside a string, as in a script or an attribute, hides its names behind the backslashes.
  const plain = text.replaceAll('\\/', '/').replaceAll('\\"', '"');
  const out = plain
    .replace(/\b(?:https?|wss?):\/\/[^\s"'<>\\)]+/g, (address) => cleanUrl(address))
    .replace(/([?&]|&amp;)([\w.%-]+)=([^&#\s"'<>\\]+)/g, (all, lead, name, value) => (isSecretName(decoded(name)) || OPAQUE.test(value) ? `${lead}${name}=${HIDDEN}` : all))
    .replace(/(["']?)\b([A-Za-z_][\w-]*)\1(\s*[:=]\s*)(["']?)([^"'\s,;&}<>?/]+)/g, (all, quote, name, sep, open, value) => (
      isSecretName(name) && (quote || sep.includes('=') || /\d/.test(value)) ? `${quote}${name}${quote}${sep}${open}${HIDDEN}` : all))
    .replace(/\b(Bearer|Basic)\s+(?=[A-Za-z_\-+/.]*[0-9=])[A-Za-z0-9_\-+/=.]{8,}/g, `$1 ${HIDDEN}`)
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, HIDDEN);
  return out === plain ? text : out;
}

// A value under a secret name goes whole, whatever it is made of.
function cleanValue(value: unknown, name?: string): unknown {
  if (name !== undefined && isSecretName(name) && value !== null && typeof value !== 'boolean') return HIDDEN;
  if (typeof value === 'string') return cleanText(value);
  if (Array.isArray(value)) return value.map((item) => cleanValue(item));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, cleanValue(item, key)]));
  return value;
}

function cleanText(text: unknown): string {
  const whole = String(text);
  if (/^\s*[[{]/.test(whole)) {
    try {
      const parsed = JSON.parse(whole);
      const safe = JSON.stringify(cleanValue(parsed));
      return safe === JSON.stringify(parsed) ? whole : safe;
    } catch { /* not JSON after all */ }
  }
  return cleanString(whole);
}

// What a request sends: JSON, a form, or parts of which only the names are shown.
function cleanBody(body: string): string {
  if (body.startsWith('--') && body.includes('name="')) return `multipart, fields: ${[...body.matchAll(/\bname="([^"]*)"/g)].map((m) => m[1]).join(', ')}`;
  if (/^[^=&\s{[<]+=[^&\s]*(&[^=&\s]+=?[^&\s]*)*$/.test(body)) return cleanQuery(body);
  return cleanText(body);
}

function cleanHtml(html: string): string {
  return cleanString(html
    .replace(/(<script\b[^>]*>)[\s\S]*?(<\/script>)/gi, '$1$2')
    // A handler in an attribute is the inside of a script too.
    .replace(/(<[^<>]*?\son[a-z]+=)("[^"]*"|'[^']*')/gi, '$1""')
    .replace(/<(input|meta)\b[^>]*>/gi, (tag) => (/type=["']?(hidden|password)|csrf|xsrf|token|nonce/i.test(tag)
      ? tag.replace(/\b(value|content)=("[^"]*"|'[^']*')/gi, `$1="${HIDDEN}"`)
      : tag)));
}

export const safeUrl = (address: string): Safe => cleanUrl(address) as Safe;
export const safeText = (text: unknown): Safe => cleanText(text) as Safe;
export const safeBody = (body: string): Safe => cleanBody(body) as Safe;
export const safeHtml = (html: string): Safe => cleanHtml(html) as Safe;

/** A value as JSON, with what stands under a secret name gone. */
export function safeJson(value: unknown): Safe {
  return `${JSON.stringify(cleanValue(value), null, 2)}\n` as Safe;
}

/** For what stays as it is: the text and the picture of `look`, a file it fetched, what a script saves itself. */
export const asItIs = <T extends string | Uint8Array>(value: T): Safe<T> => value as Safe<T>;

/** A sentence of our own: what is written stays, what is put into it goes through the cleaning. */
export const safe = (words: TemplateStringsArray, ...values: unknown[]): Safe =>
  words.reduce((out, word, index) => out + cleanText(values[index - 1]) + word) as Safe;

export const joined = (lines: readonly Safe[], by: string = '\n'): Safe => lines.join(by) as Safe;

/** For a quiet profile: every address down to its site, so that no path, query or title in one is named. */
export const sitesOnly = (text: string): Safe => cleanText(text).replace(/\b(?:https?|wss?|file|data|blob):[^\s"<>]*[^\s"<>.,;:]/gi,
  (address) => (/^(https?|wss?):/i.test(address) && URL.canParse(address) ? new URL(address).origin : 'an address')) as Safe;

/** A name for what an address or a script chose, which says nothing about it: two rounds of FNV-1a. */
export const nameless = (text: string): string => [0x811c9dc5, 0x01000193].map((seed) => {
  let hash = seed;
  for (let at = 0; at < text.length; at++) hash = Math.imul(hash ^ text.charCodeAt(at), 0x01000193) >>> 0;
  return hash.toString(16).padStart(8, '0');
}).join('');
