import { scenarios } from '../verification/contract.ts';
import { uuid } from './files.ts';

// Receipts contain private evidence. Build terminal output from scratch, including
// nested records; even diagnostic text, paths and model explanations are untrusted.
type Row = Record<string, unknown>;
function row(value: unknown): Row {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {};
}
function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
function count(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}
function flag(value: unknown) {
  return typeof value === 'boolean' ? value : undefined;
}
function id(value: unknown, pattern: RegExp) {
  return typeof value === 'string' && pattern.test(value) ? value : undefined;
}
function choice(value: unknown, options: readonly string[]) {
  return options.find(option => option === value);
}
function choices(value: unknown, options: readonly string[]) {
  return list(value).flatMap(item => choice(item, options) ?? []);
}

const incident = /^INC-[a-f0-9]{16}$/;
const activity = /^(?:scout|echo(?:-SC-00[1-8])?|(?:mender|skeptic)-INC-[a-f0-9]{16}-[1-3])$/;
const timestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const outcomes = ['ACCEPTED_LOCALLY', 'REJECTED', 'REQUIRES_HUMAN_REVIEW', 'BLOCKED'];
const nextActions = ['Restore local Gemma before a new run', 'Review Echo model or harness failure', 'No repair requested',
  'Review changed or missing patch or verification evidence', 'Start a new autonomous:host run in host PowerShell for repair',
  'Review integration and verification diagnostics', 'Check attempt and verification evidence',
  'Human approval and remote SonarQube for the exact revision required', 'Repair attempt limit reached'];
const invariants = ['inventory', 'paidTotal', 'onePayment', 'cancellation', 'confirmation', 'oneBooking',
  'bookingResponse', 'subsequentBooking', 'requestConflict', 'commitCheckpoint', 'identicalRetry'];
const diagnostics = ['EMPTY_RESPONSE', 'MARKDOWN_WRAPPED_JSON', 'MALFORMED_JSON', 'UNEXPECTED_RESPONSE_FIELD',
  'SCHEMA_VALIDATION', 'UNSUPPORTED_PROVIDER_CAPABILITY', 'duplicate proposal', 'IF_CONDITION', 'RETURN_VALUE',
  'SLASH', 'FORMAT', 'SQL_SCOPE', 'SYNTAX', 'BIND_ARGUMENT', 'CONST_ONLY'];

function scenario(value: unknown) {
  const item = row(value);
  // Summary metrics are flat, whereas a saved Skeptic result embeds the ledger.
  const observed = row(item.observed ?? item);
  return { scenarioId: choice(item.scenarioId, scenarios), outcome: choice(item.outcome, ['passed', 'violation', 'harness_error']),
    expectedBookings: count(item.expectedBookings ?? row(item.expected).bookings), bookings: count(observed.bookings),
    paidPaise: count(observed.paidPaise), available: count(observed.available),
    violatedInvariants: choices(item.violatedInvariants, invariants) };
}

export function attemptReport(value: unknown) {
  const item = row(value);
  const init = row(item.initialization);
  const diagnostic = list(item.diagnostic).map(message => diagnostics.find(code => typeof message === 'string' &&
    (message === code || message.startsWith(`${code}:`) || message.startsWith(`${code} at `))) ?? 'OTHER');
  return { incidentId: id(item.incidentId, incident), number: count(item.number),
    status: choice(item.status, ['proposed', 'invalid', 'unavailable', 'unsafe', 'uncertain']),
    modelSteps: count(item.modelSteps), durationMs: count(item.durationMs), exitCode: count(item.exitCode) ?? null,
    changedFiles: choices(item.changedFiles, ['sample-app/store.ts']), diagnostic,
    initialization: { requestedContext: count(init.requestedContext), promptBytes: count(init.promptBytes),
      evidenceBytes: count(init.evidenceBytes) } };
}

export function verdictReport(value: unknown) {
  const item = row(value);
  const tests = row(item.regressions);
  return { outcome: choice(item.outcome, outcomes), results: list(item.results).map(scenario),
    regressions: item.regressions ? { tests: count(tests.tests), passed: flag(tests.passed),
      typecheck: flag(tests.typecheck), durationMs: count(tests.durationMs) } : undefined,
    sonarGate: choice(item.sonarGate, ['pending']), mergeEligible: item.mergeEligible === false ? false : undefined };
}

export function verdictsReport(value: unknown) {
  if (!Array.isArray(value)) return null;
  return value.map(row).map(item => ({ incidentId: id(item.incidentId, incident), number: count(item.number),
    confirmedBaseline: choices(item.confirmedBaseline, scenarios), verdict: verdictReport(item.verdict) }));
}

export function incidentsReport(value: unknown) {
  if (!Array.isArray(value)) return null;
  return value.map(row).map(item => ({ id: id(item.id, incident), severity: choice(item.severity, ['critical', 'high']),
    scenarioIds: choices(item.scenarioIds, scenarios), violatedInvariants: choices(item.violatedInvariants, invariants),
    results: list(item.evidence).map(scenario) }));
}

export function statusReport(value: unknown, progress?: unknown) {
  const item = row(value);
  const runId = id(item.runId, uuid);
  if (!runId) return null;
  const activities = list(row(progress).activities).map(row).map(entry => ({ step: id(entry.step, activity),
    status: choice(entry.status, ['started', 'succeeded', 'failed', 'compensated']), at: id(entry.at, timestamp) }));
  const last = activities.at(-1);
  const running = item.outcome === 'RUNNING';
  const failed = running && last?.status === 'failed';
  let pending = choice(item.pending, nextActions) ?? id(item.pending, activity);
  if (running && last?.step) {
    pending = last.step;
    if (last.status === 'succeeded') pending = `Continue after ${last.step}`;
    if (failed) pending = `Review failed activity: ${last.step}`;
  }
  return { runId, mode: choice(item.mode, ['host', 'advisory']), replayed: count(item.replayed),
    startedAt: id(item.startedAt, timestamp), updatedAt: (running && last?.at) || id(item.updatedAt, timestamp),
    outcome: failed ? 'REQUIRES_HUMAN_REVIEW' : choice(item.outcome, [...outcomes, 'NO_INCIDENTS', 'RUNNING']),
    pending,
    completedScenarios: list(item.completedScenarios).map(scenario), harnessErrors: choices(item.harnessErrors, scenarios),
    incidentIds: list(item.incidentIds).flatMap(ref => id(ref, incident) ?? []), attempts: list(item.attempts).map(attemptReport),
    verification: list(item.verification).map(row).map(review => ({ confirmedBaseline: choices(review.confirmedBaseline, scenarios),
      ...verdictReport(review) })), progress: progress ? { activities } : undefined,
    sonarGate: choice(item.sonarGate, ['pending']), mergeEligible: item.mergeEligible === false ? false : undefined };
}
