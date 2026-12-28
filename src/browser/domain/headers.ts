// What the browser sets itself and a page's own fetch may not.
const BROWSERS_OWN = /^(:|sec-|proxy-)|^(accept-encoding|connection|content-length|cookie|host|origin|referer|user-agent|te|upgrade|via|keep-alive|expect|dnt|date|trailer|transfer-encoding)$/i;

export const copyable = (headers: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(headers).filter(([name]) => !BROWSERS_OWN.test(name)));
