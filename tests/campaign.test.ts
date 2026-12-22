import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test, vi } from 'vitest';
import { activity, drive } from '../phase3/journal.ts';
import { read, runPath } from '../phase3/files.ts';
import { requestStop, runCampaign } from '../phase3/campaign/runner.ts';
import { campaignPath, create, duration, elapsed, events, ledger, stateOf } from '../phase3/campaign/storage.ts';
import { report } from '../phase3/campaign/report.ts';
import { ollama, timeout } from '../phase3/campaign/resources.ts';

function temporary(onFinished: (fn: () => void) => void) {
  const base = mkdtempSync(resolve('runs/campaign-test-'));
  onFinished(() => rmSync(base, { recursive: true, force: true, maxRetries: 3 }));
  return base;
}

test('seven hour default, short smoke, bounds and elapsed time exclude offline and suspended gaps', () => {
  expect(duration('start', [])).toBe(25_200_000);
  expect(duration('start', ['--hours', '7'])).toBe(25_200_000);
  expect(duration('smoke', ['--minutes', '0.5'])).toBe(30_000);
  for (const arg of ['0', '-1', 'NaN', 'Infinity', '25']) expect(() => duration('start', ['--hours', arg])).toThrow();
  expect(() => duration('smoke', ['--hours', '1'])).toThrow();
  expect(elapsed(1000, 1000, 'processing')).toMatchObject({ activeMs: 1000, waitingMs: 0, gap: false });
  expect(elapsed(2000, 2000, 'waiting')).toMatchObject({ waitingMs: 2000, activeMs: 0 });
  expect(elapsed(2000, 0, 'offline')).toMatchObject({ downtimeMs: 2000, activeMs: 0 });
  expect(elapsed(120_000, 120_000, 'processing')).toMatchObject({ gap: true, downtimeMs: 120_000, activeMs: 0 });
  expect(elapsed(20_000, 500, 'processing').gap).toBe(true);
  expect(elapsed(165_000, 165_000, 'processing', 'observed').activeMs).toBe(165_000);
  expect(elapsed(165_000, 165_000, 'processing', 'interrupted').activeMs).toBe(0);
});

test('a real killed campaign releases the global lock and resumes the committed Omega step exactly once',
  { timeout: 120_000 }, async ({ onTestFinished }) => {
    const base = temporary(onTestFinished);
    const child = fork(resolve('tests/fixtures/campaign-recovery.ts'), [base], { execArgv: [], timeout: 90_000 });
    const exited = once(child, 'exit');
    onTestFinished(async () => {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      await exited;
    });
    const [message] = await Promise.race([once(child, 'message'), exited]);
    const { campaignId, runId } = message;
    const dir = runPath(runId);
    onTestFinished(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
    const inspect = async () => {};
    const noop = { inspect, investigate: async () => {} };
    await expect(runCampaign(base, 1000, noop)).rejects.toThrow(/locked|busy/i);
    expect(child.kill('SIGKILL')).toBe(true);
    await exited;
    await expect(runCampaign(base, 1000, noop)).rejects.toThrow('Resume unfinished');
    let checkpoint;
    const state = await runCampaign(base, campaignId, { inspect, investigate: async (log, recovering) => {
      checkpoint = await drive(log.state.runId, recovering, driver => driver.execute([
        activity('scout', 'scout', async () => { throw new Error('Duplicate execution'); }),
      ]));
      requestStop(base, campaignId);
    } });
    expect(checkpoint).toEqual({ scout: child.pid });
    expect(state).toMatchObject({ status: 'stopped', recoveries: 1, iteration: 1 });
    const summary = report(base, campaignId);
    expect(summary).toMatchObject({ recoveryCount: 1, mergeEligible: false, status: 'stopped' });
    await expect(runCampaign(base, campaignId, noop)).rejects.toThrow('already closed');
  });

test('append-only evidence detects tampering and reprojects a flushed event after a missed state rename', ({ onTestFinished }) => {
  const base = temporary(onTestFinished);
  const state = create(base, 1000);
  const log = ledger(base, state);
  log.emit('campaign_started');
  const previous = stateOf(base, state.campaignId);
  log.emit('integration_check', {}, 'waiting');
  const recovered = ledger(base, previous);
  expect(recovered.state.sequence).toBe(2);
  const file = join(log.dir, 'events.jsonl');
  const rows = events(log.dir, state);
  expect(rows.map(r => r.sequence)).toEqual([1, 2]);
  expect(rows[1]?.previous).toBe(rows[0]?.hash);
  expect(rows.every(r => new Date(r.timestamp).toISOString() === r.timestamp)).toBe(true);
  writeFileSync(file, read(file).replace('integration_check', 'altered'));
  expect(() => report(base, state.campaignId)).toThrow('chain mismatch');
  expect(() => campaignPath(base, '..')).toThrow();
});

test('unavailable integrations stay explicit, never propagate raw provider text', async () => {
  try {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new Error('private-body'))
      .mockResolvedValueOnce(Response.json({ models: [] })).mockResolvedValueOnce(new Response(null, { status: 503 })));
    expect(await ollama()).toMatch(/unavailable/);
    expect(await ollama()).toMatch(/Missing local model/);
    expect(await ollama()).toBe('Ollama HTTP 503');
    vi.stubEnv('CAMPAIGN_HTTP_TIMEOUT_MS', '0');
    expect(() => timeout('HTTP')).toThrow();
  } finally { vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});
