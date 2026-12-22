import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { createRunDirectory, databasePath, evidencePath, requireScenario, reserveDatabase } from './storage.ts';
import { contract, plan, type Parameters, type Scenario } from './contract.ts';
import { verify } from './check.ts';
import { exercise, type Trace } from './exercise.ts';
import { inspect, type State } from './state.ts';

// Hash only executable inputs. This identifies a fixture; it never authorizes it as a repair baseline.
export function applicationRevision() {
  const hash = createHash('sha256');
  for (const file of ['app.ts', 'store.ts', 'cli.ts']) {
    hash.update(file).update(readFileSync(new URL(`../sample-app/${file}`, import.meta.url)));
  }
  return `sha256:${hash.digest('hex')}`;
}

export function newRun() {
  return { ...createRunDirectory(), applicationRevision: applicationRevision() };
}

export async function runScenario(run: ReturnType<typeof newRun>, id: Scenario, seed: number, parameters?: Parameters) {
  const scenarioId = requireScenario(id);
  const started = performance.now();
  const timestamp = new Date().toISOString();
  const fixture = plan(scenarioId, seed, parameters);
  let database = '';
  const trace: Trace = { pids: [], replies: [], failureCheckpoint: null };
  let observed: State | null = null;
  let violatedInvariants: string[] = [];
  let error: string | undefined;
  try {
    // Refuse a reused fixture rather than mixing earlier state into the observations.
    database = reserveDatabase(run.runId, scenarioId);
    await exercise(run.runId, fixture, trace);
    observed = inspect(databasePath(run.runId, scenarioId));
    violatedInvariants = verify(fixture, observed, trace.replies, trace.checkpointState);
  } catch (cause) {
    error = cause instanceof Error ? cause.message : 'Scenario execution failed';
  }
  const outcome = error !== undefined ? 'harness_error' : violatedInvariants.length ? 'violation' : 'passed';
  const event = {
    timestamp, runId: run.runId, scenarioId, seed, ...(parameters && { parameters }), requestId: fixture.first.requestId,
    applicationRevision: run.applicationRevision, contractId: contract.id, database, ...trace,
    requests: fixture.requests, expected: fixture.expected, observed, violatedInvariants,
    durationMs: Math.round(performance.now() - started),
    outcome, harnessPassed: error === undefined, error,
  };
  appendFileSync(evidencePath(run.runId), `${JSON.stringify(event)}\n`, { mode: 0o600 });
  return event;
}
