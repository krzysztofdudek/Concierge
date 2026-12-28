// The made-up website as a small web server on this computer, for a real browser.
import { createServer, type Server } from 'node:http';
import { moment } from '../pace.ts';
import { answer, workerOf, render } from '../ports/browser/site.ts';
import type { village } from '../worlds/village.ts';

export type Hit = { method: string; path: string; headers: Record<string, string>; body: string };

const listen = (server: Server) => new Promise<string>((done) => server.listen(0, '127.0.0.1', () => {
  done(`http://127.0.0.1:${(server.address() as { port: number }).port}`);
}));

export async function serve({ site }: Pick<typeof village, 'site'>, { slow = async () => {} }: { slow?: () => Promise<void> } = {}) {
  const hits: Hit[] = [];
  const visits = new Map<string, number>();
  const changed = { renamed: new Map<number, string>(), put: [] as { name: string; bytes: number }[] };
  const elsewhereHits: Hit[] = [];
  // What the browser asked for and gave up before an answer.
  const given = new Map<string, PromiseWithResolvers<void>>();
  const abandoned = (path: string) => (given.get(path) ?? given.set(path, Promise.withResolvers()).get(path)!);
  const read = (seen: Hit[], reply: (hit: Hit) => { status: number; headers: Record<string, string>; body: string; raw?: Uint8Array }) =>
    createServer((request, response) => {
      let body = '';
      request.on('data', (part) => { body += part; });
      request.on('end', async () => {
        await slow();
        const hit = { method: request.method ?? 'GET', path: request.url ?? '/', headers: request.headers as Record<string, string>, body };
        seen.push(hit);
        if (hit.path.startsWith('/never/')) { response.on('close', () => abandoned(hit.path).resolve()); return; }
        const out = reply(hit);
        response.writeHead(out.status, { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', ...out.headers });
        response.end(out.raw ?? out.body);
      });
    });
  // Redirects whose target is only known once the servers listen.
  const leads = new Map<string, { to: string; status: number }>();
  const main = read(hits, (hit): { status: number; headers: Record<string, string>; body: string; raw?: Uint8Array } => {
    const url = new URL(hit.path, 'http://localhost');
    const led = leads.get(url.pathname);
    if (led !== undefined) return { status: led.status, headers: { location: led.to, ...(led.status === 301 ? { 'cache-control': 'max-age=600' } : {}) }, body: '' };
    if (url.pathname === '/worker.js') {
      const of = site.routes[url.searchParams.get('of') ?? ''];
      return { status: 200, headers: { 'content-type': 'text/javascript' }, body: of && 'page' in of ? workerOf(of.page) : '' };
    }
    // Sends on what a page asks, as the worker of many sites does.
    if (url.pathname === '/passing-worker.js') {
      return { status: 200, headers: { 'content-type': 'text/javascript' }, body: "oninstall = () => skipWaiting();\nonactivate = (e) => e.waitUntil(clients.claim());\nonfetch = (e) => e.respondWith(fetch(e.request));\n" };
    }
    // Asks what a message names and says when the answer came.
    if (url.pathname === '/service-worker.js') {
      return { status: 200, headers: { 'content-type': 'text/javascript' }, body: "onmessage = (e) => fetch(e.data).catch(() => {}).then(() => e.source.postMessage('asked'));\n" };
    }
    const out = answer(site, hit, { now: moment(), visits, ...changed });
    return { ...out, body: out.page ? render(out.page, out.member, url.pathname) : out.body };
  });
  // `/closed` lets no page of another site ask it.
  const other = read(elsewhereHits, (hit): { status: number; headers: Record<string, string>; body: string } => (leads.has(`elsewhere${hit.path}`) && hit.method !== 'OPTIONS' ? { status: 302, headers: { location: leads.get(`elsewhere${hit.path}`)!.to }, body: '' } : { status: 200, headers: { 'content-type': 'application/json', ...(hit.path === '/closed' ? { 'access-control-allow-origin': 'https://nobody.example' } : {}) }, body: '{}' }));
  const [origin, elsewhere] = [await listen(main), await listen(other)];
  const close = (server: Server) => new Promise<void>((done) => { server.closeAllConnections(); server.close(() => done()); });
  return { origin, elsewhere, hits, elsewhereHits, abandoned: (path: string) => abandoned(path).promise, lead: (path: string, to: string, status = 302) => { leads.set(path, { to, status }); }, async close() { await close(main); await close(other); } };
}
