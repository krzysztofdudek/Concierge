// A website as data, and what it answers. The simulated browser asks it in memory, the small web server for a real one.

export type Sends = { method: string; path: string; headers?: Record<string, string>; body?: unknown };

export type Element =
  | { text: string }
  /** With `into`, the frame of that name is led there and the page stays. */
  | { link: string; to: string; download?: boolean; into?: string }
  | { button: string; sends: Sends }
  | { password: string }
  | { hidden: string; value: string }
  | { frame: string; shown: boolean; name?: string }
  | { greets: { member: string; stranger: string } }
  /** Says what the page sees of the browser it is in. */
  | { seen: true };

/** A script of the page sends the tab on to `goes` once it has loaded. `late` is sent once the page has finished loading; `holds` is an address it waits for, which a real server never answers. */
export type Page = { title: string; elements: Element[]; loads?: Sends[]; worker?: Sends[]; onScroll?: Sends[]; late?: Sends[]; holds?: string; goes?: string };

export type Route =
  | { page: Page; signedInOnly?: boolean }
  | { file: string; type: string; signedInOnly?: boolean }
  /** A file that is no text: so many bytes, every value among them. */
  | { binary: number; type: string }
  /** An answer in JSON. `needs` are headers that only the site's own page sends; `changes` marks what is no reading. */
  | { api: unknown; needs?: Record<string, string>; echo?: boolean; changes?: boolean; sets?: string }
  | { status: number }
  /** Answers `free` times, then says to wait, `times` times, and then answers again. `after` is what `Retry-After` holds: `inSeconds` makes it a date. */
  | { busy: number; times: number; free?: number; after?: string | { inSeconds: number }; api: unknown }
  | { redirect: string }
  /** A list whose name can be changed: GET gives it, POST `{ list, name }` changes it. */
  | { list: number }
  /** A place for files: GET lists them, POST with `?name=` puts one there. */
  | { place: true }
  /** New items that come over the day, one every `every` milliseconds since midnight. */
  | { feed: readonly string[]; every: number };

export type Site = {
  account: { email: string; password: string };
  cookie: { name: string; value: string };
  /** Stands in the address of the sign-in page that the site sends a stranger to. */
  ticket: string;
  signInPath: string;
  routes: Record<string, Route>;
};

export type Request = { method: string; path: string; headers: Record<string, string>; body?: string };
export type Response = { status: number; headers: Record<string, string>; type: string; body: string; page?: Page; raw?: Uint8Array; member: boolean };

const respond = (status: number, type: string, body: string, headers: Record<string, string> = {}, member = false): Response =>
  ({ status, type, body, headers: { 'content-type': type, ...headers }, member });

export const binaryOf = (length: number): Uint8Array => Uint8Array.from({ length }, (_, i) => (i * 7 + (i >> 8)) & 255);

/** What an answer depends on besides the request: the time, and what was asked before. */
export type Moment = { now: number; visits: Map<string, number> } & Changed;

/** What people changed on the site since it was opened: the names of lists, and the files that were put there. */
export type Changed = { renamed: Map<number, string>; put: { name: string; bytes: number }[] };

export function answer(site: Site, { method, path, headers, body }: Request, moment: Moment): Response {
  const [name = '/'] = path.split('?');
  const member = (headers.cookie ?? '').includes(`${site.cookie.name}=${site.cookie.value}`);
  if (name === site.signInPath && method === 'POST') {
    const form = new URLSearchParams(body);
    return form.get('email') === site.account.email && form.get('password') === site.account.password
      ? respond(302, 'text/plain', '', { location: '/', 'set-cookie': `${site.cookie.name}=${site.cookie.value}; Path=/; HttpOnly` })
      : respond(302, 'text/plain', '', { location: site.signInPath });
  }
  const route = site.routes[name];
  if (!route) return respond(404, 'text/plain', 'there is no such page');
  if ('status' in route) return respond(route.status, 'text/plain', `answered ${route.status}`);
  if ('busy' in route) {
    const visit = (moment.visits.get(name) ?? 0) + 1;
    moment.visits.set(name, visit);
    const free = route.free ?? 0;
    if (visit <= free || visit > free + route.times) return respond(200, 'application/json', JSON.stringify(route.api));
    const after = typeof route.after === 'object' ? new Date(moment.now + route.after.inSeconds * 1000).toUTCString() : route.after;
    return respond(route.busy, 'text/plain', `answered ${route.busy}`, after === undefined ? {} : { 'retry-after': after });
  }
  if ('redirect' in route) return respond(302, 'text/plain', '', { location: route.redirect });
  const json = (value: unknown) => respond(200, 'application/json', JSON.stringify(value), {}, member);
  if ('list' in route) {
    if (method === 'POST') {
      const asked = JSON.parse(body || '{}') as { list?: unknown; name?: unknown };
      if (Number(asked.list) !== route.list || typeof asked.name !== 'string' || !asked.name) return respond(400, 'text/plain', 'there is no such list, or no name');
      moment.renamed.set(route.list, asked.name);
    }
    return json({ id: route.list, name: moment.renamed.get(route.list) ?? 'Tools' });
  }
  if ('place' in route) {
    if (method === 'POST') moment.put.push({ name: new URLSearchParams(path.split('?')[1]).get('name') ?? 'file', bytes: new TextEncoder().encode(body).length });
    return json({ files: moment.put });
  }
  if ('feed' in route) {
    const count = Math.floor((moment.now % 86_400_000) / route.every) + 1;
    const last = Math.floor(moment.now / route.every);
    // The newest twenty of today.
    return json({ items: Array.from({ length: Math.min(count, 20) }, (_, i) => last - i).map((id) => ({ id, name: route.feed[id % route.feed.length] })) });
  }
  if ('signedInOnly' in route && route.signedInOnly && !member) return respond(302, 'text/plain', '', { location: `${site.signInPath}?ticket=${site.ticket}` });
  if ('page' in route) return { ...respond(200, 'text/html', render(route.page, member), {}, member), page: route.page };
  if ('file' in route) return respond(200, route.type, route.file, {}, member);
  if ('binary' in route) return { ...respond(200, route.type, '', {}, member), raw: binaryOf(route.binary) };
  if (Object.entries(route.needs ?? {}).some(([header, value]) => headers[header] !== value)) return respond(400, 'text/plain', 'the page sends more than that');
  return respond(200, 'application/json', JSON.stringify(route.echo ? { asked: body ?? '' } : route.api), route.sets ? { 'set-cookie': route.sets } : {}, member);
}

const fetchOf = ({ method, path, headers, body }: Sends) =>
  `fetch(${JSON.stringify(path)}, ${JSON.stringify({ method, headers, body: body === undefined ? undefined : JSON.stringify(body) })})`;

/** The script of the worker of a page. */
export const workerOf = (page: Page): string => (page.worker ?? []).map(fetchOf).join(';\n');

export function render(page: Page, member: boolean, path = ''): string {
  const one = (element: Element): string => {
    if ('text' in element) return `<p>${element.text}</p>`;
    if ('link' in element) return `<p><a href="${element.to}"${element.download ? ' download' : ''}${element.into ? ` target="${element.into}"` : ''}>${element.link}</a></p>`;
    if ('button' in element) return `<button onclick='${fetchOf(element.sends)}'>${element.button}</button>`;
    if ('password' in element) return `<form method="post" action="${element.password}"><input name="email" id="email"><input type="password" name="password" id="password"><input type="submit" value="Sign in"></form>`;
    if ('hidden' in element) return `<input type="hidden" name="${element.hidden}" value="${element.value}">`;
    if ('frame' in element) return `<iframe src="${element.frame}"${element.name ? ` name="${element.name}"` : ''}${element.shown ? '' : ' style="display:none"'}></iframe>`;
    if ('seen' in element) return `<p id="seen"></p><script>document.getElementById('seen').textContent = 'automated: ' + navigator.webdriver + '; language: ' + navigator.language + '; agent: ' + navigator.userAgent</script>`;
    return `<p>${member ? element.greets.member : element.greets.stranger}</p>`;
  };
  const scripts = [
    ...(page.loads ?? []).map(fetchOf),
    ...(page.late ? [`addEventListener("load", () => { ${page.late.map(fetchOf).join('; ')} })`] : []),
    ...(page.worker ? [`new Worker("/worker.js?of=${encodeURIComponent(path)}")`] : []),
    ...(page.goes ? [`addEventListener("load", () => { location.href = ${JSON.stringify(page.goes)} })`] : []),
    ...(page.onScroll ? [`addEventListener("scroll", () => { ${page.onScroll.map(fetchOf).join('; ')} }, { once: true })`] : []),
  ];
  return `<!doctype html><title>${page.title}</title><body>${page.elements.map(one).join('\n')}${page.onScroll ? '<div style="height:3000px"></div>' : ''}${page.holds ? `<img src="${page.holds}">` : ''}<script>${scripts.join(';\n')}</script></body>`;
}
