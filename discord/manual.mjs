import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { uuid } from '../phase3/files.ts';
import { readCampaign } from './review.mjs';
import { report } from './morning.mjs';

const allowed = new Set([
  'https://deja-vu-nightshift.vercel.app',
  'http://127.0.0.1:4173',
  'http://127.0.0.1:4174',
  'http://127.0.0.1:4186',
]);
export function manualServer(key, send, load = readCampaign) {
  let busy = false,
    after = 0;
  return createServer(async (req, res) => {
    const done = (status) => {
      res.writeHead(status);
      res.end();
    };
    res.setHeader('Cache-Control', 'no-store');
    const origin = req.headers.origin;
    if (req.headers.host !== '127.0.0.1:' + req.socket.localPort || !allowed.has(origin))
      return done(403);
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'POST');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization');
      res.setHeader('Access-Control-Allow-Private-Network', 'true');
      return done(204);
    }
    if (req.method !== 'POST' || req.headers.authorization !== 'Bearer ' + key) return done(403);
    const campaign = req.url.slice(1);
    if (!uuid.test(campaign)) return done(400);
    if (busy || Date.now() < after) return done(429);
    busy = true;
    try {
      const data = load(campaign);
      if (data.state.status === 'running') return done(409);
      const summary = data.summary();
      if (summary.campaignId !== campaign) return done(409);
      const content =
        '**Shared from the dashboard · recorded results**\n' + report(summary, data.issues);
      const receipt = await send({ content, allowedMentions: { parse: [] } });
      if (!receipt?.id) throw Error('No receipt');
      after = Date.now() + 15000;
      return done(204);
    } catch {
      return done(502);
    } finally {
      busy = false;
    }
  });
}
export function startSharing(send) {
  const key = randomBytes(24).toString('hex');
  const server = manualServer(key, send);
  server.on('error', () =>
    console.warn('Manual sharing unavailable. Check port 4198. Automatic handovers continue.'),
  );
  server.listen(4198, '127.0.0.1', () => {
    console.log('Private dashboard pairing code (keep out of screenshots):');
    console.log('http://127.0.0.1:4198/#' + key);
  });
  return server;
}
