import { mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test } from 'vitest';
import { canonical, plan, scenarios } from '../verification/contract.ts';
import { newRun, runScenario } from '../verification/run.ts';
import { checkScenario, confirmBaseline, snapshot, type Evidence } from '../phase3/skeptic.ts';
import { copySample } from '../phase3/proposal.ts';
import { revision, verified } from '../phase3/files.ts';
import { schedule, variation } from '../phase3/campaign/scout.ts';
import { groupIncidents } from '../phase3/agents.ts';

test('Scout preserves canonical coverage and chooses reproducible, bounded investigations', () => {
  expect(schedule(81, 0, [], 'SC-008').configurations[0]).toEqual({ scenarioId: 'SC-008', seed: 42 });
  const risks = ['SC-002', 'SC-003'] as const;
  expect(schedule(81, 1, [...risks]).focus).toBe('SC-003');
  const seen = new Set<string>();
  for (let n = 1; n < 100; n++) {
    const batch = schedule(81, n, [...risks]);
    expect(batch).toEqual(schedule(81, n, [...risks]));
    expect(batch.configurations.map(c => c.scenarioId).sort()).toEqual(scenarios);
    for (const c of batch.configurations) seen.add(JSON.stringify(c.parameters));
  }
  expect(seen.size).toBeGreaterThan(100);
});

test('rejects invalid, incomplete, excessive and irrelevant scenario parameters', () => {
  for (const seed of [NaN, 0x80000000, -1, 1.5]) expect(() => plan('SC-001', seed)).toThrow();
  for (const input of [{}, { ...canonical('SC-003'), path: 'x' }, ...[
    { capacity: 0 }, { retries: 0 }, { retries: 7 }, { retries: 1.5 }, { retries: NaN }, { retries: '1' },
    { restarts: 2 }, { restarts: 0 }, { capacity: 1000 }, { delayMs: 1 }, { conflicts: 2 },
  ].map(p => ({ ...canonical('SC-003'), ...p }))]) {
    expect(() => plan('SC-003', 4, input as ReturnType<typeof canonical>)).toThrow();
  }
  expect(() => plan('SC-004', 2, { ...canonical('SC-004'), capacity: 2 })).toThrow();
  expect(() => plan('SC-005', 2, { ...canonical('SC-005'), purchases: 5, capacity: 4 })).toThrow();
  expect(() => plan('SC-007', 2, { ...canonical('SC-007'), delayMs: 2000 })).toThrow();
});

test('real variations change requests, delays, restarts and ledgers; Skeptic replays the exact recorded inputs',
  { timeout: 180_000 }, async ({ onTestFinished }) => {
    const events: Evidence[] = [];
    const configs = scenarios.map(id => variation(id, 39));
    for (const config of configs) {
      const { scenarioId: id, parameters: p, seed } = config;
      if (!p) throw new Error('Expected variation');
      if (id === 'SC-003') p.restarts = 2;
      const run = newRun();
      onTestFinished(() => rmSync(run.directory, { recursive: true, force: true }));
      const e = await runScenario(run, id, seed, p);
      expect(e.error).toBeUndefined();
      expect(e.observed?.capacity).toBe(p.capacity);
      expect(e.parameters).toEqual(p);
      if (id === 'SC-003') expect(e.pids).toHaveLength(3);
      if (id === 'SC-004') expect(e.observed?.available).toBe(0);
      if (id === 'SC-007') expect(e.durationMs).toBeGreaterThanOrEqual(p.delayMs);
      if (id === 'SC-006') expect(e.observed).toMatchObject({ refunds: 1, available: p.capacity });
      expect(e.replies).toHaveLength(Math.max(p.purchases, p.concurrent) + p.retries + p.cancellations + p.conflicts - Number(id === 'SC-003'));
      events.push(e);
    }
    if (events[0]?.applicationRevision === verified) {
      expect(confirmBaseline(events, configs)).toEqual(scenarios);
      expect(() => confirmBaseline(events)).toThrow('mismatch');
      const incidents = groupIncidents(events);
      expect(incidents).toHaveLength(1);
      expect(incidents[0]?.reproduce[0]).toMatch(/SC-002 39 [\w-]+$/);
    } else expect(groupIncidents(events)).toEqual([]);
    const dir = mkdtempSync(resolve('runs/variation-'));
    onTestFinished(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
    const candidate = revision(copySample(join(dir, 'work')));
    const check = snapshot(dir, candidate);
    const config = configs[2]!;
    const replay = checkScenario(check, 'SC-003', candidate, config);
    expect(replay.parameters).toEqual(config.parameters);
    expect(replay.observed).toEqual(events[2]?.observed);
    expect(() => checkScenario(check, 'SC-003', candidate, { ...config,
      parameters: { ...config.parameters!, capacity: 25 } })).toThrow('mismatch');
  });
