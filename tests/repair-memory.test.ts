import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test } from 'vitest';
import { contract } from '../verification/contract.ts';
import { newRun, runScenario } from '../verification/run.ts';
import { digest, read, verified } from '../phase3/files.ts';
import { groupIncidents } from '../phase3/agents.ts';
import { legacyRecheck, legacyTestOnly, memory, record, remember, type Knowledge, type Review } from '../phase3/campaign/memory.ts';
import { variation } from '../phase3/campaign/scout.ts';
import { report } from '../phase3/campaign/report.ts';
import { observation } from '../phase3/campaign/observation.ts';
import { create, ledger } from '../phase3/campaign/storage.ts';

function temporary(onFinished: (fn: () => void) => void) {
  const base = mkdtempSync(resolve('runs/repair-memory-'));
  onFinished(() => rmSync(base, { recursive: true, force: true, maxRetries: 3 }));
  return base;
}

test('repair history survives new campaigns; reuse is not a generation, rejection retires a patch, budgets persist', ({ onTestFinished }) => {
  const base = temporary(onTestFinished);
  const fingerprint = 'INC-0123456789abcdef';
  const known: Knowledge = { fingerprint, applicationRevision: verified, contractId: contract.id,
    triggers: [{ scenarioId: 'SC-002', seed: 42, reproduce: 'npm.cmd run scenario -- SC-002 42', bookingRun: randomUUID() }],
    violatedInvariants: ['identicalRetry'], attempts: [], compatible: null, lastCheck: null, lastVerifiedAt: null,
    escalation: null, rejectedDigests: [] };
  const runId = randomUUID();
  const review: Review = { runId, source: { runId, number: 1 }, reused: false, at: new Date().toISOString(),
    candidateRevision: digest('candidate'), patchDigest: digest('patch'), status: 'proposed', reasons: [],
    verdict: 'ACCEPTED_LOCALLY', regressions: null, regression: false };
  memory(base).store(record(known, review));
  const restored = memory(base).load(fingerprint)!;
  expect(memory(base).risks()).toEqual(['SC-002']);
  expect(restored.compatible).toEqual(review.source);
  const reuse = { ...review, runId: randomUUID(), reused: true };
  record(restored, reuse);
  expect(restored.attempts).toHaveLength(1);
  record(restored, { ...reuse, verdict: 'REJECTED', regression: true, reasons: ['SC-002: identicalRetry'] });
  expect(restored.compatible).toBeNull();
  expect(restored.rejectedDigests).toEqual([review.patchDigest]);
  for (const number of [2, 3]) record(restored, { ...review, source: { runId, number }, verdict: 'REJECTED' });
  expect(restored.escalation).toMatch(/limit/);
  expect(() => record(restored, { ...review, runId: randomUUID() })).toThrow('budget');
  expect(() => memory(base).load('../other')).toThrow();
  const regressions = { passed: false, typecheck: true, tests: 173, durationMs: 1000 };
  const old: Review = { ...reuse, verdict: 'REJECTED', reasons: ['Automated tests failed'], regressions };
  expect(legacyTestOnly(old)).toBe(true);
  expect(legacyTestOnly({ ...old, reasons: [...old.reasons, 'SC-008: requestConflict'] })).toBe(false);
  expect(legacyTestOnly({ ...old, regressions: { ...regressions, typecheck: false } })).toBe(false);
  expect(legacyTestOnly({ ...old, regressions: { ...regressions, failures: [] } })).toBe(false);
  expect(legacyTestOnly({ ...old, reused: false })).toBe(false);
  expect(legacyTestOnly({ ...old, regression: true })).toBe(false);
  const unsafe = { ...restored, attempts: [...restored.attempts.slice(1), { ...review, status: 'unsafe' as const }] };
  expect(legacyRecheck(unsafe, () => {})).toBeNull();
  record(restored, old);
  expect(legacyRecheck(restored, () => {})).toBeNull();
  expect(restored.attempts).toHaveLength(3);
});

test('morning report deduplicates measured incidents and preserves exact replay data without claiming a repair',
  { timeout: 90_000 }, async ({ onTestFinished }) => {
    const base = temporary(onTestFinished);
    const state = create(base, 5000);
    const log = ledger(base, state);
    log.emit('campaign_started');
    for (const seed of [17, 87]) {
      const run = newRun();
      onTestFinished(() => rmSync(run.directory, { recursive: true, force: true }));
      const config = variation('SC-002', seed);
      const event = await runScenario(run, config.scenarioId, seed, config.parameters);
      expect(event.harnessPassed).toBe(true);
      log.emit('database_observation', { ...observation(event), agent: 'echo' });
      for (const incident of groupIncidents([event])) {
        const item = remember(incident);
        memory(base).store(item);
        log.emit('incident', { fingerprint: item.fingerprint, violatedInvariants: item.violatedInvariants,
          before: [observation(event)], reproduce: incident.reproduce });
      }
    }
    const summary = report(base, state.campaignId);
    expect(summary).toMatchObject({ title: 'The Morning After', uniqueConfigurations: 2, scenariosExecuted: 2,
      repairAttempts: 0, newlyGeneratedRepairs: 0, reusedRepairs: 0, mergeEligible: false, finishedAt: null });
    const incidents = JSON.parse(read(join(log.dir, 'incidents.json')));
    if (incidents.length) {
      expect(summary.distinctDefects).toBe(1);
      expect(incidents[0].occurrences).toBe(2);
      expect(summary.simulatedFinancialDiscrepancies.simulatedBaselinePaise).toBeGreaterThan(0);
      const replay = JSON.parse(read(join(log.dir, incidents[0].replay)));
      expect(replay[1].before.parameters).toEqual(variation('SC-002', 87).parameters);
      expect(replay[1].after).toEqual([]);
    } else expect(summary.simulatedFinancialDiscrepancies.simulatedBaselinePaise).toBe(0);
    expect(JSON.parse(read(join(log.dir, 'timeline.json')))).toHaveLength(state.sequence);
    expect(JSON.parse(read(join(log.dir, 'repairs.json')))).toEqual([]);
    expect(read(join(log.dir, 'morning-report.md'))).toContain('Simulated only');
  });
