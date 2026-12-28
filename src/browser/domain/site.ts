/** Under a two-letter ending these stand for no owner of their own, as in `example.co.uk`. */
const SECOND = /^(ac|co|com|edu|gov|net|org)$/;

function siteOf(address: string): string {
  const { protocol, hostname } = new URL(address);
  const parts = hostname.split('.');
  if (/^[\d.]+$/.test(hostname) || hostname.startsWith('[') || parts.length < 3) return `${protocol}//${hostname}`;
  return `${protocol}//${parts.slice(parts.at(-1)!.length === 2 && SECOND.test(parts.at(-2)!) ? -3 : -2).join('.')}`;
}

/** Whether two addresses belong to one site, as far as a name alone tells. */
export const sameSite = (one: string, other: string): boolean => siteOf(one) === siteOf(other);
