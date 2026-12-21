import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from 'vitest';
import { verify } from '../verification/check.ts';
import { plan, scenarios } from '../verification/contract.ts';
import { newRun, runScenario } from '../verification/run.ts';
import { inspect } from '../verification/state.ts';

function fixture(onFinished: (cleanup: () => void) => void) {
  const root = mkdtempSync('runs/scenarios-');
  onFinished(() => rmSync(root, { recursive: true, force: true }));
  return newRun(root);
}

test.for(scenarios)('%s executes against isolated workers and records independently verifiable evidence',
  { timeout: 90_000 }, async (id, { onTestFinished }) => {
    const run = fixture(onTestFinished);
    const event = await runScenario(run, id, 42);
    expect(event.error).toBeUndefined();
    const observed = inspect(event.database);
    const record = JSON.parse(readFileSync(join(run.directory, 'events.jsonl'), 'utf8'));
    expect(record).toMatchObject({ scenarioId: id, runId: run.runId, seed: 42, observed,
      applicationRevision: expect.stringMatching(/^sha256:[0-9a-f]{64}$/), expected: plan(id, 42).expected });
    expect(new Date(record.timestamp).toISOString()).toBe(record.timestamp);
    expect(record.durationMs).toBeGreaterThan(0);
    expect(event.pids).not.toContain(process.pid);
    if (id === 'SC-003' || id === 'SC-004') expect(new Set(event.pids).size).toBe(2);
    if (id === 'SC-003' || id === 'SC-007') {
      expect(event.checkpointState).toMatchObject({ bookings: 1, payments: 1, available: 9, paidPaise: 50000 });
      expect(event.failureCheckpoint).toBe(id === 'SC-003' ? 'after_commit_before_response' : 'response_held_until_retry');
    }
    if (id === 'SC-003') {
      expect(event.crashExit).toBeDefined();
      expect(event.replies).toHaveLength(1);
    }
    if (id === 'SC-004') expect(event.replies.map(r => r.status).sort()).toEqual([201, 409]);
    if (id === 'SC-005') expect(new Set(observed.rows.bookings.map(b => b.requestId)).size).toBe(2);
    if (id === 'SC-006') expect(observed).toMatchObject({ refunds: 1, refundedPaise: 50000, available: 10 });
    // A real fix must be allowed to pass. Check the verdict against the measured effect, not the scenario name.
    if (observed.bookings > event.expected.bookings) {
      expect(record.outcome).toBe('violation');
      expect(record.violatedInvariants).toEqual(expect.arrayContaining(['oneBooking', 'paidTotal', 'identicalRetry']));
    } else {
      expect(record.outcome).toBe('passed');
      expect(record.violatedInvariants).toEqual([]);
    }
  });

test('a fixture collision is a harness error, not evidence of an application violation',
  { timeout: 60_000 }, async ({ onTestFinished }) => {
    const run = fixture(onTestFinished);
    const first = await runScenario(run, 'SC-001', 7);
    const repeated = await runScenario(run, 'SC-001', 8);
    expect(first.harnessPassed).toBe(true);
    expect(repeated).toMatchObject({ outcome: 'harness_error', harnessPassed: false, observed: null, violatedInvariants: [] });
    expect(inspect(first.database)).toEqual(first.observed);
  });

test('the oracle accepts a replay of the original ID and rejects a different response without a second charge',
  { timeout: 60_000 }, async ({ onTestFinished }) => {
    const run = fixture(onTestFinished);
    const event = await runScenario(run, 'SC-001', 9);
    const [reply] = event.replies;
    if (!reply || !event.observed) throw new Error('Missing normal booking');
    const retry = plan('SC-002', 9);
    expect(verify(retry, event.observed, [reply, reply])).toEqual([]);
    expect(verify(retry, event.observed, [reply, { ...reply, body: { ...reply.body, id: 99 } }]))
      .toContain('identicalRetry');
  });

test('a correct aggregate cannot hide incorrect per-booking charges or missing confirmations',
  { timeout: 60_000 }, async ({ onTestFinished }) => {
    const run = fixture(onTestFinished);
    const event = await runScenario(run, 'SC-005', 9);
    const db = new DatabaseSync(event.database);
    try {
      db.exec(`UPDATE payments SET amountPaise = CASE WHEN bookingId = 1 THEN 49999 ELSE 50001 END;
        DELETE FROM confirmations WHERE bookingId = 2;`);
    } finally {
      db.close();
    }
    const changed = inspect(event.database);
    expect(changed.paidPaise).toBe(100000);
    expect(verify(plan('SC-005', 9), changed, event.replies)).toEqual(['onePayment', 'confirmation']);
  });
