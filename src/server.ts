import { createServer, type IncomingMessage } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { Collector } from './collector.js';
import { asset, render, styles } from './render.js';
import { object, type Options } from './types.js';
import type { Location } from './locations.js';

interface Session {collector: Collector; token: string; edition: string | null}
async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 65536) throw Error('Request too large');
    chunks.push(chunk);
  }
  const data: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!object(data)) throw Error('Expected operation object');
  return data;
}
export function makeServer(roots: readonly (string | Location)[], context = 'this-machine', allowedHosts: string[] = []) {
  const sessions = new Map<string, Session>();
  return createServer(async (req, res) => {
    const send = (status: number, value: unknown, kind = 'application/json', sid?: string) => {
      const raw = Buffer.from(typeof value === 'string' ? value : JSON.stringify(value));
      res.writeHead(status, {'Content-Type': `${kind}; charset=utf-8`, 'Content-Length': raw.length,
        'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
        ...(sid ? {'Set-Cookie': `wrapped=${sid}; Path=/; HttpOnly; SameSite=Strict`} : {})});
      res.end(raw);
    };
    try {
      const host = new URL(`http://${req.headers.host ?? ''}`);
      if (host.username || host.password || host.pathname !== '/' || host.search || host.hash || !['127.0.0.1', 'localhost', '[::1]', ...allowedHosts].includes(host.hostname)) return send(403, {error: 'Host not approved'});
      const cookies = Object.fromEntries((req.headers.cookie ?? '').split(';').filter(c => c.includes('=')).map(c => c.trim().split('=')));
      let sid = cookies.wrapped;
      if (!sessions.has(sid)) {
        if (sessions.size >= 20) sessions.delete(sessions.keys().next().value!);
        sid = randomBytes(24).toString('base64url');
        sessions.set(sid, {collector: new Collector(roots, context), token: randomBytes(24).toString('base64url'), edition: null});
      }
      const session = sessions.get(sid)!;
      const route = new URL(req.url ?? '/', host).pathname;
      if (req.method === 'GET') {
        if (route === '/') return send(200, asset('index.html').replace('__TOKEN__', session.token).replace('__STYLE__', styles()), 'text/html', sid);
        if (route === '/app.js') return send(200, asset('app.js'), 'text/javascript', sid);
        if (route === '/api/plan') return send(200, session.collector.plan(), undefined, sid);
        if (route === '/edition' && session.edition) return send(200, session.edition, 'text/html', sid);
        return send(404, {error: 'Not found. Compose an edition first.'}, undefined, sid);
      }
      if (req.method !== 'POST') return send(405, {error: 'Unsupported method'});
      const token = req.headers['x-wrapped-token'];
      if ((req.headers.origin && new URL(req.headers.origin).host !== host.host) || typeof token !== 'string' || token.length !== session.token.length || !timingSafeEqual(Buffer.from(token), Buffer.from(session.token))) return send(403, {error: 'Open this local app and approve the operation there.'});
      const data = await body(req), collector = session.collector;
      if (route === '/api/discover') {
        session.edition = null;
        return send(200, collector.discover(data.approved, data.roots ?? []), undefined, sid);
      }
      if (route === '/api/revoke') {
        collector.revoke(); session.edition = null;
        return send(200, {audit: collector.audit}, undefined, sid);
      }
      if (route === '/api/analyze') {
        const options: Options = {};
        for (const k of ['author', 'timezone', 'start', 'end'] as const) {
          if (k in data) { if (typeof data[k] !== 'string') throw Error('Invalid option'); options[k] = data[k]; }
        }
        if ('quotes' in data) { if (typeof data.quotes !== 'boolean') throw Error('Invalid quotes option'); options.quotes = data.quotes; }
        if ('localOperator' in data) { if (typeof data.localOperator !== 'boolean') throw Error('Invalid attribution option'); options.localOperator = data.localOperator; }
        const report = collector.analyze(data.selected, data.generation, data.approved, options);
        session.edition = render(report);
        return send(200, {report, audit: collector.audit, edition_url: '/edition'}, undefined, sid);
      }
      return send(404, {error: 'Unknown operation'}, undefined, sid);
    } catch {
      if (!res.headersSent && !res.destroyed) send(400, {error: 'Operation not approved, invalid scope/options, or no selected sources. Review the scope and rediscover if it changed.'});
    }
  });
}
