/** Under a two-letter ending these stand for no owner of their own, as in `example.co.uk`. */
export const SECOND = /^(ac|co|com|edu|gov|net|org)$/;

/** An ending under which anybody may have a name, as far as a name alone tells. */
const isPublicEnding = (host: string): boolean => {
  const parts = host.split('.');
  return parts.length < 2 || (parts.length === 2 && parts[1]!.length === 2 && SECOND.test(parts[0]!));
};

/**
 * Whether an address belongs to what `to` names: one origin, or with `*.` in front of its host the subdomains of that
 * host. Null for anything else, a star alone or before a public ending too.
 */
export function namedSite(to: unknown): ((address: string) => boolean) | null {
  const [, scheme, star, rest] = (typeof to === 'string' && /^(https?:\/\/)(\*\.)?([^/?#@*\\\s]+)\/?$/i.exec(to)) || [];
  if (!scheme || !URL.canParse(`${scheme}${rest}`)) return null;
  const named = new URL(`${scheme}${rest}`);
  const host = named.hostname;
  if (star && (/^[\d.]+$|^\[/.test(host) || host.split('.').includes('') || isPublicEnding(host))) return null;
  return (address) => {
    const one = new URL(address);
    return one.protocol === named.protocol && one.port === named.port && (star ? one.hostname.endsWith(`.${host}`) : one.hostname === host);
  };
}
