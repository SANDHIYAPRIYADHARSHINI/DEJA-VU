import { statSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { digest, directory, read, regular, uuid, verified } from '../../phase3/files.ts';
import { reviewedInsertion } from '../../phase3/proposal.ts';
import {
  contract,
  encode,
  scenarios,
  validate,
  type Parameters,
  type Scenario,
} from '../../verification/contract.ts';

export const agents = ['scout', 'echo', 'mender', 'skeptic'] as const;
export const kinds = [
  'campaign_started',
  'campaign_completed',
  'campaign_stopped',
  'workflow_completed',
  'integration_check',
  'integration_failure',
  'quality_gate',
  'candidate_quality_gate',
  'checkpoint_recovery',
  'checkpoint',
  'agent_started',
  'agent_decision',
  'model_requested',
  'model_completed',
  'scenario_selected',
  'database_observation',
  'incident',
  'human_review',
  'legacy_verification_requested',
  'generation_started',
  'repair_reused',
  'repair_attempt',
  'candidate_rejected',
  'verification_passed',
] as const;
export type Fields = Record<string, unknown>;
export function fields(value: unknown): Fields {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Fields) : {};
}
export function choice<const T extends readonly string[]>(value: unknown, values: T): T[number] | null {
  return values.find((v) => v === value) ?? null;
}
export const count = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null);
export const token = (v: unknown, pattern: RegExp) => (typeof v === 'string' && pattern.test(v) ? v : null);
export const hash = (v: unknown) => token(v, /^sha256:[a-f0-9]{64}$/);
export const iso = (v: unknown) =>
  typeof v === 'string' && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v ? v : null;
export function invariantList(value: unknown) {
  return Object.keys(contract.invariants).filter((rule) => Array.isArray(value) && value.includes(rule));
}
export function small(path: string) {
  if (!regular(path) || statSync(path).size > 1024 * 1024) throw new Error('Unavailable receipt');
  return read(path);
}
export function maybe<T>(readValue: () => T): T | null {
  try {
    return readValue();
  } catch {
    return null;
  }
}
export function ledgerCounts(value: unknown) {
  const row = fields(value);
  return {
    bookings: count(row.bookings),
    payments: count(row.payments),
    available: count(row.available),
    confirmations: count(row.confirmations),
    paid: count(row.paidPaise),
    refunded: count(row.refundedPaise),
  };
}
export function configuration(id: Scenario, seed: number, input: unknown) {
  const parameters = input as Parameters | undefined;
  if (parameters !== undefined) validate(id, seed, parameters);
  if (seed >= 0x80000000) throw new Error('Invalid seed');
  return `npm.cmd run scenario -- ${id} ${seed}${parameters ? ` ${encode(parameters)}` : ''}`;
}

const reviewReasons = [
  'Automated tests failed',
  'Typecheck failed',
  'duplicate proposal',
  'Incomplete verification',
  'Prohibited file or patch mismatch',
  'Verifier, snapshot integrity or regression execution failed',
  'All scenarios, typecheck, regressions and scope checks passed',
  'launch or session failure',
  'unexpected workspace modification',
  'interrupted; inspect workspace',
  'Candidate needs exact-commit remote analysis and human approval',
  'Review failed or unavailable framework analysis',
  'Unsafe proposal or attempt limit',
  'Uncertain or unsafe attempt: inspect before further generation',
  'Three generation attempts exhausted',
  'Verification or Tirion unavailable',
  'Local model unavailable; no repair generated',
  'Unusable historical evidence',
  'Disk reserve or campaign log limit reached',
  'Disk full',
  'Workflow or evidence integrity failure; inspect last Omega checkpoint',
  'Prior incident coverage',
  'Gemma recommendation',
  'Contract coverage',
] as const;
export function reason(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const allowed = choice(v, reviewReasons);
  if (allowed) return allowed;
  const scenario = choice(v.slice(0, 6), scenarios);
  const rules = invariantList(v.slice(8).split(', '));
  return scenario && rules.length ? `${scenario}: ${rules.join(', ')}` : null;
}

// No model text is returned. Regenerate the exact restricted insertion from
// validated structured decisions, match both digests, expose added lines only.
export function additions(
  runs: string,
  source: Fields,
  fingerprint: string,
  candidate: string,
  patch: string,
) {
  const id = token(source.runId, uuid);
  const n = count(source.number);
  if (!id || !n || n > 3 || !/^INC-[a-f0-9]{16}$/.test(fingerprint)) return null;
  const folder = directory(
    join(directory(join(directory(join(runs, 'autonomous')), id)), `${fingerprint}-${n}`),
  );
  const attempt = JSON.parse(small(join(folder, 'attempt.json')));
  if (
    attempt.status !== 'proposed' ||
    !attempt.proposalJson ||
    attempt.baselineRevision !== verified ||
    attempt.patchDigest !== patch ||
    attempt.candidateRevision !== candidate ||
    attempt.exitCode !== 0 ||
    attempt.modelSteps < 1 ||
    !isDeepStrictEqual(attempt.changedFiles, ['sample-app/store.ts'])
  )
    return null;
  const checked = reviewedInsertion(attempt);
  if (checked.patch !== small(join(folder, 'proposal.patch')) || digest(checked.patch) !== patch) return null;
  return checked.patch.split('\n').filter((line) => line.startsWith('+ '));
}

function acceptedExample(runs: string) {
  const id = 'adccf3cc-e643-43ef-aee8-a4ce1184177d';
  const dir = directory(join(directory(join(runs, 'autonomous')), id));
  const attempt = JSON.parse(small(join(dir, 'verdicts.json')))[0];
  const { results, outcome, regressions, mergeEligible } = attempt.verdict;
  const conflict = results[7];
  const [owner, other] = conflict.replies;
  const revision = hash(attempt.candidateRevision);
  if (
    !revision ||
    outcome !== 'ACCEPTED_LOCALLY' ||
    mergeEligible !== false ||
    results.length !== 8 ||
    regressions.passed !== true ||
    regressions.typecheck !== true ||
    !scenarios.every(
      (id, i) =>
        results[i].scenarioId === id &&
        results[i].contractId === contract.id &&
        results[i].applicationRevision === revision &&
        results[i].harnessPassed === true &&
        results[i].outcome === 'passed',
    ) ||
    owner.requestId !== other.requestId ||
    conflict.requests[0].customerId === conflict.requests[1].customerId ||
    other.status !== contract.invariants.requestConflict.status ||
    Object.keys(other.body).join() !== 'error' ||
    !isDeepStrictEqual(conflict.observed, conflict.checkpointState)
  )
    return null;
  return {
    id,
    revision,
    status: count(other.status),
    payments: count(conflict.observed.payments),
    tests: count(regressions.tests),
  };
}

// Historical case study, never a result attributed to the selected campaign.
export function falseFix(runs: string) {
  const id = '8b814f47-a0a9-4152-975b-d2615218c69a';
  const dir = directory(join(directory(join(runs, 'autonomous')), id));
  const attempt = JSON.parse(small(join(dir, 'verdicts.json')))[1];
  const results = attempt.verdict.results;
  const conflict = results[7];
  const [owner, other] = conflict.replies;
  if (
    attempt.number !== 2 ||
    attempt.verdict.outcome !== 'REJECTED' ||
    results.length !== 8 ||
    !scenarios.every(
      (id, i) =>
        results[i].scenarioId === id &&
        results[i].harnessPassed === true &&
        results[i].outcome === (i === 7 ? 'violation' : 'passed'),
    ) ||
    !conflict.violatedInvariants.includes('requestConflict') ||
    other.status !== 201 ||
    owner.requestId !== other.requestId ||
    !owner.body?.id ||
    owner.body.id !== other.body?.id ||
    conflict.requests[0].customerId === conflict.requests[1].customerId ||
    other.body.customerId !== conflict.requests[0].customerId ||
    !isDeepStrictEqual(conflict.checkpointState, conflict.observed)
  )
    return null;
  return {
    id,
    revision: hash(attempt.candidateRevision),
    status: count(other.status),
    expected: contract.invariants.requestConflict.status,
    payments: count(conflict.observed.payments),
    violations: invariantList(conflict.violatedInvariants),
    accepted: maybe(() => acceptedExample(runs)),
  };
}
