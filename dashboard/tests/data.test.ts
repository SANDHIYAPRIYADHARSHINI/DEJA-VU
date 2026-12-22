import { afterEach, expect, test } from 'vitest';
import { once } from 'node:events';
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { create, ledger } from '../../phase3/campaign/storage.ts';
import { service } from '../server/api.ts';
import { catalog, snapshot } from '../server/data.ts';
import { configuration, reason } from '../server/safe.ts';
import { canonical } from '../../verification/contract.ts';

const temporary: string[] = [];
afterEach(() => {
  for (const path of temporary.splice(0)) rmSync(path, { recursive: true, force: true });
});
function fixture() {
  const runs = mkdtempSync(join(tmpdir(), 'control-room-'));
  temporary.push(runs);
  const base = join(runs, 'campaigns');
  mkdirSync(base);
  const state = create(base, 600000);
  const log = ledger(base, state);
  log.emit('campaign_started', { prompt: 'private payload', token: 'private payload' });
  return { runs, base, id: state.campaignId, log, path: join(log.dir, 'events.jsonl') };
}

test('uses the last durable prefix, ignores an in-flight tail and leaves every evidence byte and timestamp intact', () => {
  const { runs, base, id, log, path } = fixture();
  log.emit('agent_started', { agent: 'scout', step: 'scout', raw: 'private payload' });
  log.emit('checkpoint', { agent: 'scout', step: 'scout' });
  log.emit('human_review', { reason: 'private payload', step: 'private payload' });
  appendFileSync(path, '{"incomplete":');
  const original = readFileSync(path);
  const stamp = statSync(path).mtimeMs;
  expect(catalog(runs).campaigns[0]?.id).toBe(id);
  const result = snapshot(runs, id);
  expect(result.events).toHaveLength(4);
  expect(JSON.stringify(result)).not.toContain('private payload');
  expect(result).toMatchObject({
    status: 'running',
    stats: { checkpoints: 1, before: null, after: null },
    falseFix: null,
  });
  expect(readFileSync(path)).toEqual(original);
  expect(statSync(path).mtimeMs).toBe(stamp);
  create(base, 10000);
  expect(catalog(runs).pending).toBe(1);
});

test('fails closed on a changed ledger, missing evidence, invalid paths and untrusted fields', () => {
  const { runs, id, path } = fixture();
  writeFileSync(path, readFileSync(path, 'utf8').replace('campaign_started', 'campaign_stopped'));
  expect(() => snapshot(runs, id)).toThrow();
  expect(() => snapshot(runs, '../.env')).toThrow();
  expect(catalog(join(runs, 'not-present'))).toEqual({ campaigns: [], pending: 0 });
  expect(reason('failed: secret bearer value')).toBeNull();
  expect(reason('SC-008: bookingResponse, requestConflict, private')).toBe(
    'SC-008: bookingResponse, requestConflict',
  );
  expect(() => configuration('SC-008', 42, { ...canonical('SC-008'), prompt: 'private' })).toThrow();
});

test('HTTP exposes only local GET projections and never passes through files, bodies or origins', async () => {
  const { runs, id } = fixture();
  const server = service(runs, join(runs, 'missing'));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Expected local address');
    expect(addr.address).toBe('127.0.0.1');
    const origin = `http://127.0.0.1:${addr.port}`;
    const url = `${origin}/api/campaigns/${id}`;
    const response = await fetch(url);
    expect(response.status).toBe(200);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.text()).not.toContain('private payload');
    expect((await fetch(url, { method: 'POST' })).status).toBe(405);
    expect((await fetch(url, { headers: { Origin: 'https://example.invalid' } })).status).toBe(403);
    for (const path of [
      '/.env',
      '/runs/booking.sqlite',
      '/api/campaigns/invalid',
      `/api/campaigns/${id}/events.jsonl`,
      '/assets/secret.json',
    ]) {
      expect((await fetch(origin + path)).status).toBe(404);
    }
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
