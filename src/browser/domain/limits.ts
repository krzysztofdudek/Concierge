/** Everything that a command asked for by another computer may not do. */
import { isPlainName } from '../../shared/domain/names.ts';
import { isWebAddress, noWebAddress } from '../../shared/domain/address.ts';
import { refuse, type Refusal } from '../../shared/domain/refusal.ts';
import { safe, safeUrl } from '../../shared/domain/secrets.ts';

export type Limits = { profiles: readonly string[] };

export type Asked = { command: string; profile: string | null; script?: string; flags: Record<string, unknown>; args: Record<string, unknown>; addresses: readonly string[] };

const COMMANDS = ['look', 'requests', 'check', 'ask', 'run', 'scripts'];

export const ofThisComputer = (address: string) => refuse('wrong', safe`${safeUrl(address)} is an address of the computer with the browser or of a private network, which another computer may not ask for`);

/** One spelling for each address, as a browser reads it. */
function spelled(host: string): string {
  const bare = host.replace(/^\[|\]$/g, '').replace(/%.*$/, '').replace(/\.+$/, '');
  const inside = bare.includes(':') ? `[${bare}]` : bare;
  return URL.canParse(`http://${inside}`) ? new URL(`http://${inside}`).hostname.replace(/\.+$/, '') : bare.toLowerCase();
}

/** An IPv4 address that stands inside an IPv6 one. */
function carried(host: string): string {
  const [, high, low] = /^\[(?:::ffff:|::|64:ff9b::)([\da-f]{1,4}):([\da-f]{1,4})\]$/.exec(host) ?? [];
  if (!high || !low) return host;
  const [a, b] = [Number.parseInt(high, 16), Number.parseInt(low, 16)];
  return `${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`;
}

export const isAddress = (host: string): boolean => /^(\d+\.\d+\.\d+\.\d+|\[.*\])$/.test(spelled(host));

/** 10/8, 100.64/10, 172.16/12, 192.168/16 and link-local; unique local and link-local IPv6. */
const PRIVATE = /^(10\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)[\d.]+$|^\[(f[cd][\da-f]{2}|fe[89ab][\da-f]):/;

/** Whether a name or an address means this computer, by itself or as one of its `own` addresses, or one of a private network. */
export function isHere(host: string, own: readonly string[] = []): boolean {
  const one = carried(spelled(host));
  return PRIVATE.test(one) || /(^|\.)localhost$/.test(one) || /^(127|0)\.\d+\.\d+\.\d+$/.test(one) || one === '[::1]' || one === '[::]' || own.some((mine) => carried(spelled(mine)) === one);
}

/** A word that a script or a page's API is asked with may carry an address. */
function inWord(word: string): Refusal | null {
  const bare = /^(localhost\b|127\.|0\.0\.0\.0|\[::)/i.test(word) ? [`http://${word}`] : [];
  for (const address of [...(word.match(/\b(?:https?|wss?|file|ftp):[^\s"'<>]+/gi) ?? []), ...bare]) {
    if (!URL.canParse(address)) continue;
    if (!/^(https?|wss?):/i.test(address)) return noWebAddress(address);
    if (isHere(new URL(address).hostname)) return ofThisComputer(address);
  }
  return null;
}

export function refusedFor({ profiles }: Limits, { command, profile, script, flags, args, addresses }: Asked): Refusal | null {
  if (!COMMANDS.includes(command)) return refuse('wrong', safe`"${command}" works only on the computer with the browser`);
  const allowed = profiles.join(', ');
  if (profile === null) return refuse('wrong', safe`name the profile; this computer may use: ${allowed}`);
  if (!profiles.includes(profile)) return refuse('wrong', safe`this computer may not use the profile "${profile}"; it may use: ${allowed}`);
  if (flags.reads !== undefined || args.reads !== undefined) return refuse('wrong', safe`--reads is not for another computer: from there a command only reads`);
  if (script !== undefined && !isPlainName(script)) return refuse('wrong', safe`another computer runs a learned script by its name alone, not "${script}"`);
  for (const address of addresses) {
    if (!isWebAddress(address)) return noWebAddress(address);
    if (isHere(new URL(address).hostname)) return ofThisComputer(address);
  }
  const words = [...Object.values(args), ...Object.values(flags)].flat().filter((value) => typeof value === 'string');
  for (const word of words) {
    const refusal = inWord(word);
    if (refusal) return refusal;
  }
  return null;
}
