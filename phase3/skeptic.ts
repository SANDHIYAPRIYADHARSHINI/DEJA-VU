import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { databasePath, evidencePath } from '../verification/storage.ts';
import { verify } from '../verification/check.ts';
import { contract, plan, scenarios, type Scenario } from '../verification/contract.ts';
import type { runScenario } from '../verification/run.ts';
import { inspect } from '../verification/state.ts';
import { directory, files, read, regular, revision, root, save, uuid, verified } from './files.ts';
import { audit, type Attempt } from './mender.ts';

export type Evidence = Awaited<ReturnType<typeof runScenario>>;
export type Outcome = 'ACCEPTED_LOCALLY' | 'REJECTED' | 'REQUIRES_HUMAN_REVIEW' | 'BLOCKED';
type Regression = { tests: number; passed: boolean; typecheck: boolean; durationMs: number };
export type Verdict = { outcome: Outcome; reasons: string[]; results: Evidence[]; regressions?: Regression;
  sonarGate: 'pending'; mergeEligible: false };

export function verdict(outcome: Outcome, reasons: string[], results: Evidence[] = []): Verdict {
  return { outcome, reasons, results, sonarGate: 'pending', mergeEligible: false };
}

export function confirmBaseline(events: Evidence[]) {
  if (events.length !== scenarios.length || !scenarios.every(id => events.some(e => e.scenarioId === id))) {
    throw new Error('Incomplete baseline');
  }
  for (const event of events) {
    const { scenarioId, seed, runId, checkpointState, replies } = event;
    const stored = JSON.parse(read(evidencePath(runId)));
    const fixture = plan(scenarioId, seed);
    const current = inspect(databasePath(runId, scenarioId));
    const violations = verify(fixture, current, replies, checkpointState);
    // SQLite returns null-prototype records. Compare their JSON values, not prototypes or key order.
    if (seed !== 42 || !event.harnessPassed || event.applicationRevision !== verified || event.contractId !== contract.id ||
        !isDeepStrictEqual(event.requests, fixture.requests) ||
        !isDeepStrictEqual(stored, JSON.parse(JSON.stringify(event))) || !isDeepStrictEqual(event.expected, fixture.expected) ||
        !isDeepStrictEqual(stored.observed, JSON.parse(JSON.stringify(current))) ||
        !isDeepStrictEqual(event.violatedInvariants, violations) || event.outcome !== (violations.length ? 'violation' : 'passed') ||
        (scenarioId === 'SC-003' && (!event.crashExit || new Set(event.pids).size !== 2))) {
      throw new Error('Baseline evidence mismatch');
    }
  }
  return events.map(e => e.scenarioId);
}

// A separate verifier tree resolves the real worker's static ../sample-app imports
// without changing worker IPC, redirecting its storage, or trusting a candidate harness.
function trustedCopy(from: string, to: string) {
  directory(from);
  directory(to, true);
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const src = join(from, entry.name);
    const dst = join(to, entry.name);
    if (entry.isDirectory()) trustedCopy(src, dst);
    else if (/\.(ts|yaml)$/.test(entry.name)) copyChecked(src, dst);
  }
}

function copyChecked(src: string, dst: string) {
  regular(src);
  if (!regular(dst, true)) copyFileSync(src, dst);
  if (read(src) !== read(dst)) throw new Error('Verification snapshot changed');
}

export function snapshot(dir: string, candidateRevision: string, destination = dir) {
  const check = directory(join(directory(destination), 'check'), true);
  for (const tree of ['verification', 'contracts', 'src', 'tests', 'phase3']) trustedCopy(join(root, tree), join(check, tree));
  for (const name of ['package.json', 'tsconfig.json', 'vitest.config.ts']) copyChecked(join(root, name), join(check, name));
  const app = directory(join(check, 'sample-app'), true);
  for (const name of files) copyChecked(join(dir, 'work', 'sample-app', name), join(app, name));
  if (revision(app) !== candidateRevision) throw new Error('Wrong candidate');
  directory(join(check, 'runs'), true);
  return check;
}

function node(cwd: string, args: string[], timeout: number) {
  return spawnSync(process.execPath, args, { cwd, windowsHide: true, shell: false, timeout,
    killSignal: 'SIGKILL', stdio: 'pipe', encoding: 'utf8', maxBuffer: 4 * 1024 * 1024,
    env: { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR,
      TEMP: join(cwd, 'runs'), TMP: join(cwd, 'runs'), TMPDIR: join(cwd, 'runs') } });
}

export function checkScenario(check: string, id: Scenario, candidate: string): Evidence {
  const path = join(check, 'runs', `${id}.json`);
  if (!regular(path, true)) {
    const child = node(check, ['verification/cli.ts', id, '42'], 120_000);
    if (child.error || ![0, 2].includes(child.status ?? -1)) throw new Error('Candidate harness failed');
    const { runId } = JSON.parse(child.stdout.trim().split('\n').at(-1)!);
    if (!uuid.test(runId)) throw new Error('Invalid evidence reference');
    save(path, runId);
  }
  return savedScenario(check, id, candidate);
}

function savedScenario(check: string, id: Scenario, candidate: string): Evidence {
  const runId = JSON.parse(read(join(check, 'runs', `${id}.json`)));
  if (typeof runId !== 'string' || !uuid.test(runId)) throw new Error('Invalid evidence reference');
  const evidence = directory(join(check, 'runs', 'booking', runId));
  const event: Evidence = JSON.parse(read(join(evidence, 'events.jsonl')));
  const db = join(evidence, `${id}.sqlite`);
  for (const suffix of ['', '-journal', '-shm', '-wal']) regular(db + suffix, !!suffix);
  const observed = inspect(db);
  const fixture = plan(id, 42);
  if (event.scenarioId !== id || event.runId !== runId || event.applicationRevision !== candidate || !event.harnessPassed ||
      event.contractId !== contract.id ||
      !isDeepStrictEqual(event.expected, fixture.expected) || !isDeepStrictEqual(event.requests, fixture.requests) ||
      JSON.stringify(event.observed) !== JSON.stringify(observed) || event.seed !== 42 ||
      (id === 'SC-003' && (!event.crashExit || new Set(event.pids).size !== 2))) throw new Error('Inconsistent evidence');
  const violatedInvariants = verify(fixture, observed, event.replies, event.checkpointState);
  return { ...event, expected: fixture.expected, observed, violatedInvariants,
    outcome: violatedInvariants.length ? 'violation' : 'passed' };
}

function regressions(check: string): Regression {
  const cache = join(check, 'runs', 'regressions.json');
  if (existsSync(cache)) return JSON.parse(read(cache));
  const start = performance.now();
  const typecheck = node(check, [join(root, 'node_modules/typescript/bin/tsc'), '--noEmit'], 120_000);
  const tests = node(check, [join(root, 'node_modules/vitest/vitest.mjs'), 'run', '--reporter=json'], 300_000);
  if (typecheck.error || tests.error || tests.status === null || typecheck.status === null) throw new Error('Check unavailable');
  const report = JSON.parse(tests.stdout);
  const result = { tests: report.numTotalTests, typecheck: typecheck.status === 0,
    passed: tests.status === 0 && report.success === true && report.numPassedTests > 0 && report.numPassedTests === report.numTotalTests,
    durationMs: Math.round(performance.now() - start) };
  save(cache, result);
  return result;
}

export function evaluate(results: Evidence[], tests?: Regression): Verdict {
  const failures = results.filter(r => r.violatedInvariants.length).map(r => `${r.scenarioId}: ${r.violatedInvariants.join(', ')}`);
  if (tests && !tests.passed) failures.push('Automated tests failed');
  if (tests && !tests.typecheck) failures.push('Typecheck failed');
  if (failures.length) return verdict('REJECTED', failures, results);
  if (!tests || !Number.isSafeInteger(tests.tests) || tests.tests <= 0 ||
      new Set(results.map(r => r.applicationRevision)).size !== 1 ||
      results.length !== scenarios.length || !scenarios.every(id => results.some(r =>
    r.scenarioId === id && r.contractId === contract.id && r.harnessPassed && r.outcome === 'passed' && r.observed))) {
    return verdict('BLOCKED', ['Incomplete verification'], results);
  }
  return verdict('ACCEPTED_LOCALLY', ['All scenarios, typecheck, regressions and scope checks passed'], results);
}

// Read-only reconciliation: never regenerate a missing database or rerun a
// regression command to justify a previously journaled acceptance.
export function confirmAcceptance(dir: string, attempt: Attempt, decision: Verdict) {
  audit(dir, attempt);
  const check = directory(join(dir, 'check'));
  const candidate = revision(join(check, 'sample-app'));
  if (candidate !== attempt.candidateRevision || !isDeepStrictEqual(JSON.parse(read(join(dir, 'attempt.json'))), attempt)) {
    throw new Error('Changed attempt or verification copy');
  }
  const tests: Regression = JSON.parse(read(join(check, 'runs', 'regressions.json')));
  const results = scenarios.map(id => savedScenario(check, id, candidate));
  if (!isDeepStrictEqual(tests, decision.regressions) || !isDeepStrictEqual(JSON.parse(JSON.stringify(results)), decision.results) ||
      evaluate(results, tests).outcome !== 'ACCEPTED_LOCALLY' || decision.outcome !== 'ACCEPTED_LOCALLY' ||
      decision.mergeEligible !== false || decision.sonarGate !== 'pending') throw new Error('Inconsistent local acceptance');
}

export function verifyAttempt(dir: string, attempt: Attempt, record: (event: Evidence) => void = () => {}): Verdict {
  if (attempt.status === 'unavailable') return verdict('BLOCKED', attempt.diagnostic);
  if (attempt.status === 'uncertain') return verdict('REQUIRES_HUMAN_REVIEW', attempt.diagnostic);
  if (attempt.status !== 'proposed') return verdict('REJECTED', attempt.diagnostic);
  const results: Evidence[] = [];
  try { audit(dir, attempt); }
  catch { return verdict('REJECTED', ['Prohibited file or patch mismatch']); }
  try {
    const check = snapshot(dir, attempt.candidateRevision!);
    for (const id of scenarios) {
      const evidence = checkScenario(check, id, attempt.candidateRevision!);
      results.push(evidence);
      record(evidence);
    }
    const tests = regressions(check);
    audit(dir, attempt);
    if (revision(join(check, 'sample-app')) !== attempt.candidateRevision) throw new Error('Candidate changed');
    return { ...evaluate(results, tests), regressions: tests };
  } catch {
    return verdict('BLOCKED', ['Verifier, snapshot integrity or regression execution failed'], results);
  }
}
