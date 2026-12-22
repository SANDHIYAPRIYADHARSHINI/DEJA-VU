import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { executionMode, reconcile } from '../phase3/mender.ts';
import { repairEvidence } from '../phase3/workflow.ts';
import { repairPrompt } from '../phase3/repair-input.ts';
import { rejectionHistory } from '../phase3/corrections.ts';
import type { JsonValue } from '@future-agi/omega-core';
import { DatabaseSync } from 'node:sqlite';
import { groupIncidents, investigation, survey } from '../phase3/agents.ts';
import { activity, drive, prior } from '../phase3/journal.ts';
import { databasePath } from '../verification/storage.ts';
import { scenarios } from '../verification/contract.ts';
import { runScenario, newRun } from '../verification/run.ts';
import { expect, test } from 'vitest';
import { digest, read, revision, runPath, sample, verified } from '../phase3/files.ts';
import { copySample, insertion, parseProposal, validateGuard } from '../phase3/proposal.ts';
import { checkScenario, confirmBaseline, evaluate, snapshot, type Evidence } from '../phase3/skeptic.ts';
import { falseFix } from './fixtures/false-fix.ts';

function fixture(onFinished: (cleanup: () => void) => void, prefix?: string) {
  const dir = mkdtempSync(resolve('runs/false-fix-'));
  onFinished(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  const app = copySample(join(dir, 'work'));
  const store = join(app, 'store.ts');
  // In candidate regressions the sample already contains a guard. Scope the negative
  // control before it so a real candidate cannot mask the deliberately bad decision.
  const start = '  return transaction(db, () => {';
  writeFileSync(store, prefix ? read(store).replace(start, `${start}\n    {\n${prefix}\n    }`) : insertion(falseFix).source);
  return { dir, app };
}

test('Skeptic detects disclosure from a structured false fix and returns measured SC-008 feedback',
  { timeout: 120_000 }, ({ onTestFinished }) => {
    // Intentionally incomplete: any customer can retrieve the row by request ID alone.
    const proposalJson = JSON.stringify({ rules: [
      { where: [{ column: 'requestId', op: 'eq', bind: 'requestId' }], action: 'replay' },
    ], otherwise: 'continue' });
    const { guard } = parseProposal(proposalJson);
    if (!guard) throw new Error('Expected a syntax-valid negative control');
    const { dir, app } = fixture(onTestFinished, guard);
    const candidate = revision(app);
    const check = snapshot(dir, candidate);
    const retry = checkScenario(check, 'SC-003', candidate);
    const fresh = checkScenario(check, 'SC-005', candidate);
    const conflict = checkScenario(check, 'SC-008', candidate);
    expect(retry.outcome).toBe('passed');
    expect(fresh.observed?.bookings).toBe(2);
    expect(conflict.replies[1]?.status).toBe(201);
    expect(conflict.replies[1]?.body).toEqual(conflict.replies[0]?.body);
    expect(conflict.observed).toEqual(conflict.checkpointState);
    expect(conflict.violatedInvariants).toEqual(['bookingResponse', 'requestConflict']);
    const decision = evaluate([retry, fresh, conflict]);
    expect(decision.outcome).toBe('REJECTED');
    const journal = JSON.parse(JSON.stringify({
      'mender-demo-1': { attempt: { status: 'proposed', diagnostic: [], proposalJson, guard,
        responseDigest: digest(proposalJson), patchDigest: insertion(guard).patchDigest } },
      'skeptic-demo-1': { incidentId: 'demo', number: 1, verdict: decision },
    })) as Record<string, JsonValue>;
    const feedback = rejectionHistory(journal, 'demo', 2).join('\n');
    expect(feedback).toContain(proposalJson);
    expect(feedback).not.toContain(guard);
    expect(feedback).toContain('got HTTP 201 with the original customer details; database unchanged');
  });

test('an overbroad structured conflict rule protects SC-008 but blocks legitimate purchases',
  { timeout: 120_000 }, ({ onTestFinished }) => {
    // Another negative control: reject every purchase after the first for an event.
    const { guard } = parseProposal(JSON.stringify({ rules: [
      { where: [{ column: 'eventId', op: 'eq', bind: 'eventId' }], action: 'conflict' },
    ], otherwise: 'continue' }));
    if (!guard) throw new Error('Expected a syntax-valid negative control');
    const { dir, app } = fixture(onTestFinished, guard);
    const candidate = revision(app);
    const check = snapshot(dir, candidate);
    const conflict = checkScenario(check, 'SC-008', candidate);
    expect(conflict.outcome).toBe('passed');
    expect(conflict.replies[1]).toMatchObject({ status: 409, body: { error: 'sold_out' } });
    expect(conflict.observed).toEqual(conflict.checkpointState);
    const fresh = checkScenario(check, 'SC-005', candidate);
    expect(fresh.violatedInvariants).toContain('subsequentBooking');
    expect(evaluate([conflict, fresh]).outcome).toBe('REJECTED');
  });

test('deliberately wrong customer-wide false fix passes crash replay but Skeptic rejects SC-005',
  { timeout: 120_000 }, ({ onTestFinished }) => {
    const { dir, app } = fixture(onTestFinished);
    const candidate = revision(app);
    const check = snapshot(dir, candidate);
    const retry = checkScenario(check, 'SC-003', candidate);
    expect(retry.outcome).toBe('passed');
    expect(retry.observed?.payments).toBe(1);
    expect(evaluate([retry]).outcome).toBe('BLOCKED');
    const second = checkScenario(check, 'SC-005', candidate);
    expect(second.observed?.bookings).toBe(1);
    expect(second.violatedInvariants).toContain('subsequentBooking');
    const results = [retry, second, ...scenarios.filter(id => id !== 'SC-003' && id !== 'SC-005')
      .map(id => checkScenario(check, id, candidate))];
    expect(results.filter(r => r.outcome !== 'passed' && r.scenarioId !== 'SC-008').map(r => r.scenarioId)).toEqual(['SC-005']);
    const conflict = results.find(r => r.scenarioId === 'SC-008')!;
    if (conflict.outcome === 'violation') expect(conflict.violatedInvariants).toContain('requestConflict');
    const decision = evaluate(results);
    expect(decision).toMatchObject({ outcome: 'REJECTED', sonarGate: 'pending', mergeEligible: false });
    expect(decision.reasons.join()).toContain('subsequentBooking');
    // Exercise cumulative handovers using the actual, deliberately wrong fixture's verdict.
    const first = 'SLASH at 3:45: Remove comments, slashes and backslashes.';
    const rejected = { status: 'proposed', guard: falseFix, diagnostic: [], patchDigest: insertion(falseFix).patchDigest };
    const journal = JSON.parse(JSON.stringify({
      'mender-demo-1': { attempt: { status: 'invalid', diagnostic: [first], guard: 'never forward invalid output' } },
      'skeptic-demo-1': { incidentId: 'demo', number: 1, verdict: { outcome: 'REJECTED', reasons: [first], results: [] } },
      'mender-demo-2': { attempt: rejected },
      'skeptic-demo-2': { incidentId: 'demo', number: 2, verdict: decision },
    })) as Record<string, JsonValue>;
    const feedback = rejectionHistory(journal, 'demo', 3);
    expect(feedback).toContain(`Attempt 1: ${first}`);
    expect(feedback.join()).toContain(falseFix);
    expect(feedback.join()).not.toContain('never forward');
    for (const reason of decision.reasons) expect(feedback).toContain(`Attempt 2: ${reason}`);
    expect(rejectionHistory(journal, 'demo', 2)).toEqual([`Attempt 1: ${first}`]);
    expect(() => rejectionHistory(journal, 'demo', 4)).toThrow('Invalid repair round');
    expect(() => rejectionHistory(journal, 'other', 3)).toThrow('Missing handover');
    const altered = { ...journal, 'mender-demo-2': { attempt: { ...rejected, patchDigest: 'mismatch' } } };
    expect(() => rejectionHistory(altered, 'demo', 3)).toThrow('Invalid prior proposal');
    const prompt = repairPrompt({ reproduce: 'SC-005', event: second, feedback }, { number: 3, feedback });
    expect(prompt.text.split(falseFix)).toHaveLength(2);
    expect(prompt.text).toContain(first);
    for (const reason of decision.reasons) expect(prompt.text).toContain(reason);
    expect(checkScenario(check, 'SC-005', candidate).runId).toBe(second.runId);
  });

test('the repair boundary rejects arbitrary code, tools, paths and extra files', ({ onTestFinished }) => {
  expect(() => runPath('../other')).toThrow();
  for (const invalid of ['process.exit(0)', 'return globalThis;', 'import "node:fs";',
    'const x = db.prepare("DELETE FROM bookings").get();', 'const x = db.prepare(`SELECT ${process.pid} FROM bookings`).get();',
    'const x = db.prepare("SELECT * FROM bookings; DELETE FROM payments").get();',
    'const x = db.prepare("SELECT * FROM bookings").run();', `${falseFix}\n// other change`, '']) {
    expect(validateGuard(invalid)).toBe(false);
  }
  const { app } = fixture(onTestFinished);
  writeFileSync(join(app, '.env'), 'not a permitted file');
  expect(() => revision(app)).toThrow('Unexpected files');
  rmSync(join(app, '.env'));
  mkdirSync(join(app, 'tests'));
  expect(() => revision(app)).toThrow('Unexpected files');
});

test('a persisted Omega activity replays the real SC-003 result without launching a second worker pair',
  { timeout: 90_000 }, async ({ onTestFinished }) => {
    const id = randomUUID();
    const dir = runPath(id, true);
    const run = newRun();
    onTestFinished(() => {
      for (const path of [dir, run.directory]) rmSync(path, { recursive: true, force: true, maxRetries: 3 });
    });
    const steps = [activity('echo-SC-003', 'echo', async () => runScenario(run, 'SC-003', 42))];
    const first = await drive(id, false, driver => driver.execute(steps));
    const original = prior<Evidence>(first, 'echo-SC-003');
    expect(original.pids).toHaveLength(2);
    expect(original.harnessPassed).toBe(true);
    steps.push(activity('skeptic-read', 'skeptic', async previous => prior<Evidence>(previous, 'echo-SC-003').pids));
    const replay = await drive(id, true, async driver => ({ results: await driver.execute(steps), count: driver.replayed() }));
    expect(replay.count).toBe(1);
    expect(replay.results['skeptic-read']).toEqual(original.pids);
    const logs = read(join(dir, 'events.jsonl')).trim().split('\n').map(line => JSON.parse(line));
    expect(logs.filter(row => row.event === 'started' && row.step === 'echo')).toHaveLength(1);
    expect(logs.find(row => row.event === 'resumed').replayed).toBe(1);
  });

test('independent ledger verification detects drift and groups only measured retry defects',
  { timeout: 180_000 }, async ({ onTestFinished }) => {
    const plan = investigation(survey(), 'SC-003: investigate crash durability first');
    expect(plan.selected[0]).toBe('SC-003');
    expect(plan.selected.slice().sort()).toEqual(scenarios);
    const events: Evidence[] = [];
    for (const id of plan.selected) {
      const run = newRun();
      onTestFinished(() => rmSync(run.directory, { recursive: true, force: true }));
      events.push(await runScenario(run, id, 42));
    }
    expect(events.every(e => e.harnessPassed)).toBe(true);
    const incidents = groupIncidents(events);
    if (events[0]?.applicationRevision === verified) {
      expect(revision(sample)).toBe(verified);
      expect(confirmBaseline(events)).toEqual(plan.selected);
      expect(incidents).toHaveLength(1);
      const incident = groupIncidents(events.slice().reverse())[0]!;
      const input = repairEvidence(incident, '', []);
      expect(input.reproduce).toBe('npm.cmd run scenario -- SC-003 42');
      expect(input.event).toEqual(events[0]);
      const prompt = repairPrompt(input, { number: 1, feedback: [] });
      expect(repairPrompt(input)).toEqual(prompt);
      expect(repairPrompt({ ...input, feedback: ['prior observation'] }).text).toContain('prior observation');
      expect(repairPrompt(input).text).not.toContain('prior observation');
      expect(prompt.promptBytes).toBe(Buffer.byteLength(prompt.text));
      expect(prompt.promptBytes).toBeLessThan(6500);
      for (const id of incident.scenarioIds) expect(prompt.text).toContain(id);
      for (const part of [input.reproduce, 'requestConflict', 'after_commit_before_response',
        'function book(', 'BEGIN IMMEDIATE', 'const event = db.prepare', 'HTTP 409']) expect(prompt.text).toContain(part);
      expect(prompt.text).not.toContain(input.event.database);
      expect(prompt.text).not.toContain('function cancel(');
      // An earlier syntax rejection must not hide later behavioural feedback.
      const syntax = 'Attempt 1: SLASH at 3:45';
      const behaviour = 'Attempt 2: SC-008: bookingResponse, requestConflict';
      const retry = repairPrompt({ ...input, feedback: [syntax, behaviour, 'Automated tests failed'] },
        { number: 3, feedback: [syntax] });
      expect(retry.text.split(syntax)).toHaveLength(2);
      expect(retry.text).toContain(behaviour);
      expect(retry.text).toContain('Automated tests failed');
      expect(retry.text).toContain('HTTP 409 without booking disclosure or any database change');
      expect(input.related.map(e => e.scenarioId).sort()).toEqual(['SC-002', 'SC-007', 'SC-008']);
      expect(incidents[0]?.scenarioIds.sort()).toEqual(['SC-002', 'SC-003', 'SC-007', 'SC-008']);
      const conflict = events.find(e => e.scenarioId === 'SC-008')!;
      expect(conflict.violatedInvariants).toContain('requestConflict');
      expect(conflict.observed?.payments).toBe(2);
      const db = new DatabaseSync(databasePath(events[0].runId, 'SC-003'));
      try { db.exec('DELETE FROM confirmations'); } finally { db.close(); }
      expect(() => confirmBaseline(events)).toThrow('mismatch');
    } else {
      expect(incidents).toEqual([]);
    }
    expect(() => confirmBaseline(events.slice(1))).toThrow('Incomplete');
  });

test('Scout orders distinct incident references alphabetically regardless of run or record order', ({ onTestFinished }) => {
  const dir = runPath(randomUUID(), true);
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const refs = ['INC-ffffffffffffffff', 'INC-000000000000000a', 'INC-0000000000000001'];
  const records = [...refs, refs[0]].map(id => ({ id, applicationRevision: verified }));
  writeFileSync(join(dir, 'incidents.json'), JSON.stringify(records));
  const ordered = survey().previousIncidentRefs.filter(id => refs.includes(id));
  expect(ordered).toEqual([refs[2], refs[1], refs[0]]);
});

test('legacy and advisory runs stay read-only and host execution rejects nested sessions', () => {
  expect(executionMode(undefined, {})).toBe('advisory');
  expect(executionMode('host', {})).toBe('host');
  expect(() => executionMode('other', {})).toThrow('Unknown');
  for (const key of ['TIRION_SANDBOX', 'TIRION_SANDBOX_FACTS', 'TIRION_SANDBOX_NETWORK']) {
    const env = { [key]: 'present' };
    expect(executionMode('advisory', env)).toBe('advisory');
    expect(() => executionMode('host', env)).toThrow('Host PowerShell only');
  }
});

test('a killed host activity cannot switch modes or relaunch after an uncertain reservation',
  { timeout: 150_000 }, async ({ onTestFinished }) => {
    const id = randomUUID();
    const dir = runPath(id, true);
    const reservation = join(dir, 'reservation');
    expect(reconcile(reservation)).toBeUndefined();
    const child = fork(resolve('tests/fixtures/repair-recovery.ts'), [id], { execArgv: [], timeout: 110_000 });
    const exited = once(child, 'exit');
    onTestFinished(async () => {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      await exited;
      rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    });
    const [boundary] = await Promise.race([once(child, 'message'), exited]);
    expect(boundary).toBe('reserved');
    expect(child.kill('SIGKILL')).toBe(true);
    await exited;
    await expect(drive(id, true, async () => null)).rejects.toThrow('Changed workflow identity');
    const recovered = await drive(id, true, driver => driver.execute([
      activity('mender-reservation', 'mender', async () => reconcile(reservation)),
    ]), undefined, 'host');
    expect(recovered['mender-reservation']).toMatchObject({ status: 'uncertain', changedFiles: [], modelSteps: 0 });
  });
