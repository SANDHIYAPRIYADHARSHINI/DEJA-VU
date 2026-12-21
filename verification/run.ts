import { createHash, randomUUID } from 'node:crypto';
import { appendFileSync, closeSync, mkdirSync, openSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { contract, plan, type Scenario } from './contract.ts';
import { verify } from './check.ts';
import { exercise, type Trace } from './exercise.ts';
import { inspect, type State } from './state.ts';

function applicationRevision() {
  const hash = createHash('sha256');
  for (const file of ['app.ts', 'store.ts', 'cli.ts']) {
    hash.update(file).update(readFileSync(new URL(`../sample-app/${file}`, import.meta.url)));
  }
  return `sha256:${hash.digest('hex')}`;
}

export function newRun(root = 'runs/booking') {
  const runId = randomUUID();
  const directory = join(root, runId);
  mkdirSync(directory, { recursive: true });
  return { runId, directory, applicationRevision: applicationRevision() };
}

export async function runScenario(run: ReturnType<typeof newRun>, scenarioId: Scenario, seed: number) {
  const started = performance.now();
  const timestamp = new Date().toISOString();
  const fixture = plan(scenarioId, seed);
  const database = join(run.directory, `${scenarioId}.sqlite`);
  const trace: Trace = { pids: [], replies: [], failureCheckpoint: null };
  let observed: State | null = null;
  let violatedInvariants: string[] = [];
  let error: string | undefined;
  try {
    // Refuse a reused fixture rather than mixing earlier state into the observations.
    closeSync(openSync(database, 'wx', 0o600));
    await exercise(database, fixture, trace);
    observed = inspect(database);
    violatedInvariants = verify(fixture, observed, trace.replies, trace.checkpointState);
  } catch (cause) {
    error = cause instanceof Error ? cause.message : 'Scenario execution failed';
  }
  const outcome = error !== undefined ? 'harness_error' : violatedInvariants.length ? 'violation' : 'passed';
  const event = {
    timestamp, runId: run.runId, scenarioId, seed, requestId: fixture.first.requestId,
    applicationRevision: run.applicationRevision, contractId: contract.id, database, ...trace,
    requests: fixture.requests, expected: fixture.expected, observed, violatedInvariants,
    durationMs: Math.round(performance.now() - started),
    outcome, harnessPassed: error === undefined, error,
  };
  appendFileSync(join(run.directory, 'events.jsonl'), `${JSON.stringify(event)}\n`, { mode: 0o600 });
  return event;
}
