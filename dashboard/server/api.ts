import { deliveries, phoneReviews, rehearsal } from './phone.ts';
import { latestIntegration } from './integration.ts';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { directory, regular, uuid } from '../../phase3/files.ts';
import { catalog, snapshot } from './data.ts';

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
};

export function service(runs: string, dist: string) {
  return createServer((req, res) => {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self' http://127.0.0.1:4198",
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Referrer-Policy', 'no-referrer');
    function json(status: number, data: unknown) {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(data));
    }
    const host = `127.0.0.1:${req.socket.localPort}`;
    if (
      req.headers.host !== host ||
      (req.headers.origin && req.headers.origin !== `http://${host}`) ||
      req.headers['sec-fetch-site'] === 'cross-site'
    )
      return json(403, { error: 'Local requests only' });
    if (req.method !== 'GET') return json(405, { error: 'Read only' });
    const url = req.url ?? '';
    try {
      if (url === '/api/campaigns') return json(200, catalog(runs));
      const id = url.slice('/api/campaigns/'.length);
      if (url.startsWith('/api/campaigns/') && uuid.test(id)) {
        const data: import('./data.ts').Campaign = snapshot(runs, id);
        try {
          data.verification = latestIntegration(runs);
        } catch {
          /* Invalid optional receipts are never displayed. */
        }
        try {
          return json(200, {
            ...data,
            phoneReviews: phoneReviews(runs, id),
            deliveries: deliveries(runs, id),
            rehearsal: rehearsal(runs, data),
          });
        } catch {
          return json(200, { ...data, phoneReviews: null });
        }
      }
      const type = url === '/' ? types['.html'] : types[extname(url)];
      if (
        type &&
        (url === '/' ||
          /^\/assets\/(?:[\w-]+-[\w-]{8}\.(?:js|css)|(?:manrope|jetbrains-mono)-latin-wght-normal-[\w-]{8}\.woff2)$/.test(
            url,
          ))
      ) {
        const file =
          url === '/'
            ? join(directory(dist), 'index.html')
            : join(directory(join(directory(dist), 'assets')), url.slice(8));
        regular(file);
        const bytes = readFileSync(file);
        res.writeHead(200, { 'Content-Type': type });
        return res.end(bytes);
      }
      return json(404, { error: 'Not found' });
    } catch {
      return json(503, { error: 'Snapshot unavailable' });
    }
  });
}
