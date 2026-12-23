import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { directory, digest, read, regular, uuid, verified } from '../../phase3/files.ts';
import { contract, plan, scenarios, type Parameters } from '../../verification/contract.ts';
import {
  additions,
  agents,
  choice,
  configuration,
  count,
  falseFix,
  fields,
  hash,
  invariantList,
  iso,
  kinds,
  ledgerCounts,
  maybe,
  reason,
  small,
  token,
  type Fields,
} from './safe.ts';

function campaignDir(runs: string, id: string) {
  if (!uuid.test(id)) throw new Error('Invalid campaign');
  return directory(join(directory(join(directory(runs), 'campaigns')), id));
}
function identity(state: Fields, id: string) {
  const status = choice(state.status, ['running', 'stopped', 'completed', 'review']);
  const started = iso(state.startedAt);
  const updated = iso(state.updatedAt);
  const sequence = count(state.sequence);
  const target = count(state.targetMs);
  if (
    !status ||
    !started ||
    !updated ||
    !target ||
    !sequence ||
    state.campaignId !== id ||
    !hash(state.hash) ||
    state.contractId !== contract.id ||
    state.revision !== verified
  )
    throw new Error('Campaign not ready');
  // Legacy state did not persist a smoke/start flag. Keep known IDs server-side only.
  const smoke = ['7becbf77-abd5-499c-8e12-0b26f7601076', '560a6a0b-9f3f-4759-824c-80238fb00bae'].includes(id);
  return { id, status, started, updated, target, sequence, smoke };
}
function stateAt(dir: string) {
  return fields(JSON.parse(small(join(dir, 'state.json'))));
}
export function catalog(runs: string) {
  const names =
    maybe(() => readdirSync(directory(join(directory(runs), 'campaigns'))).filter((id) => uuid.test(id))) ??
    [];
  const campaigns = names
    .map((id) => maybe(() => identity(stateAt(campaignDir(runs, id)), id)))
    .filter((c) => c !== null)
    .sort((a, b) => b.started.localeCompare(a.started));
  return { campaigns, pending: names.length - campaigns.length };
}

function gate(raw: unknown) {
  const g = fields(raw);
  const revision = token(g.revision, /^[a-f0-9]{40}$/);
  const analysis = token(g.analysisId, /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/);
  if (!revision || !analysis || g.project !== 'SANDHIYAPRIYADHARSHINI_DEJA-VU' || g.branch !== 'main')
    return null;
  return { revision, analysis, status: choice(g.gate, ['passed', 'failed', 'unknown']) };
}
function repair(data: Fields, runs: string, diffCache: Map<string, string[] | null>) {
  const verdict = choice(data.verdict, ['ACCEPTED_LOCALLY', 'REJECTED', 'BLOCKED', 'REQUIRES_HUMAN_REVIEW']);
  const source = fields(data.source);
  const fingerprint = token(data.fingerprint, /^INC-[a-f0-9]{16}$/);
  const regression = fields(data.regressions);
  const revision = hash(data.candidateRevision);
  const patch = hash(data.patchDigest);
  if (!verdict || !fingerprint) return null;
  if (revision && patch && !diffCache.has(patch)) {
    diffCache.set(
      patch,
      maybe(() => additions(runs, source, fingerprint, revision, patch)),
    );
  }
  const reasons = Array.isArray(data.reasons)
    ? data.reasons
        .map(reason)
        .filter((r) => r !== null)
        .slice(0, 12)
    : [];
  return {
    fingerprint,
    verdict,
    source: token(source.runId, uuid),
    attempt: count(source.number),
    revision,
    patch,
    reasons,
    reused: data.reused === true,
    regression: data.regression === true,
    tests: count(regression.tests),
    passed: typeof regression.passed === 'boolean' ? regression.passed : null,
    typecheck: typeof regression.typecheck === 'boolean' ? regression.typecheck : null,
    failed: count(regression.failedTests),
  };
}
function sample(data: Fields) {
  const scenario = choice(data.scenarioId, scenarios);
  const seed = count(data.seed);
  const outcome = choice(data.outcome, ['passed', 'violation', 'harness_error']);
  if (!scenario || seed === null || !outcome) throw new Error('Invalid observation');
  const reproduce = configuration(scenario, seed, data.parameters);
  const p = plan(scenario, seed, data.parameters as Parameters | undefined).parameters;
  const parameters = {
    capacity: p.capacity,
    retries: p.retries,
    restarts: p.restarts,
    delayMs: p.delayMs,
    concurrent: p.concurrent,
    purchases: p.purchases,
    cancellations: p.cancellations,
    conflicts: p.conflicts,
  };
  return {
    scenario,
    seed,
    outcome,
    ms: count(data.measuredMs),
    revision: hash(data.applicationRevision),
    reproduce,
    parameters,
    violations: invariantList(data.violatedInvariants),
    expected: ledgerCounts(data.expected),
    observed: ledgerCounts(data.observed),
  };
}
function discrepancy(value: ReturnType<typeof sample>) {
  const { expected: e, observed: o } = value;
  return o.paid === null || e.paid === null || o.refunded === null || e.refunded === null
    ? null
    : Math.abs(o.paid - o.refunded - e.paid + e.refunded);
}
function project(row: Fields, runs: string, diffs: Map<string, string[] | null>) {
  const data = fields(row.data);
  const at = iso(row.timestamp);
  const run = token(row.runId, uuid);
  const kind = choice(row.event, kinds);
  const seq = count(row.sequence);
  if (!at || !run || !kind || !seq) throw new Error('Unsupported event');
  const observation = kind === 'database_observation' ? sample(data) : null;
  return {
    seq,
    at,
    run,
    kind,
    agent: agentAtStart(row),
    scenario: choice(data.scenarioId, scenarios),
    step: token(
      data.step,
      /^(?:scout|echo|mender|skeptic)(?:-(?:INC-[a-f0-9]{16}(?:-(?:reuse|[1-3]))?|SC-00[1-8]))?$/,
    ),
    gap: row.gap === true,
    intervalMs: count(row.durationMs),
    mode: choice(row.mode, ['processing', 'waiting', 'offline']),
    handoffFrom: null as ReturnType<typeof agentAtStart>,
    reason: reason(data.reason),
    focus: choice(data.focus, scenarios),
    fingerprint: token(data.fingerprint, /^INC-[a-f0-9]{16}$/),
    observation,
    incidentScenarios:
      kind === 'incident' && Array.isArray(data.before)
        ? data.before.slice(0, 8).map((item) => choice(fields(item).scenarioId, scenarios))
        : [],
    integration: choice(data.integration, ['Ollama', 'SonarQube Cloud', 'Gemma', 'fixture']),
    repair: data.verdict ? repair(data, runs, diffs) : null,
    framework: kind === 'quality_gate' ? gate(data.framework) : null,
  };
}

function agentAtStart(row: Fields) {
  return choice(fields(row.data).agent, agents);
}

// A concurrent append may extend beyond the atomic state head. Authenticate
// exactly that committed prefix, never a partial line or a later checkpoint.
function timeline(dir: string, state: Fields, runs: string, diffs: Map<string, string[] | null>) {
  const path = join(dir, 'events.jsonl');
  regular(path);
  if (statSync(path).size > 100 * 1024 ** 2) throw new Error('Ledger too large');
  const text = read(path);
  let offset = 0;
  let previous = '';
  let last: ReturnType<typeof project> | undefined;
  const events = [];
  for (let index = 1; index <= Number(state.sequence); index++) {
    const end = text.indexOf('\n', offset);
    if (end < 0 || end - offset > 1024 ** 2) throw new Error('Missing ledger record');
    const { hash: head, ...row } = JSON.parse(text.slice(offset, end));
    if (
      row.campaignId !== state.campaignId ||
      row.sequence !== index ||
      previous !== row.previous ||
      digest(JSON.stringify(row)) !== head
    )
      throw new Error('Invalid ledger');
    if (
      index === state.sequence &&
      JSON.stringify({ ...row.checkpoint, hash: head }) !== JSON.stringify(state)
    ) {
      throw new Error('Incorrect campaign state');
    }
    previous = head;
    offset = end + 1;
    const event = project(row, runs, diffs);
    if (event.kind === 'checkpoint_recovery' || event.gap) last = undefined;
    if (event.kind === 'agent_started' && event.agent) {
      if (last?.run === event.run && last.agent !== event.agent) event.handoffFrom = last.agent;
      last = event;
    }
    events.push(event);
  }
  return events;
}

export function snapshot(runs: string, id: string) {
  const dir = campaignDir(runs, id);
  const state = stateAt(dir);
  const info = identity(state, id);
  const diffs = new Map<string, string[] | null>();
  const events = timeline(dir, state, runs, diffs);
  const obs = events.flatMap((e) => (e.observation ? [{ agent: e.agent, value: e.observation }] : []));
  const repairs = events.flatMap((e) => (e.repair ? [e.repair] : []));
  const countKind = (kind: (typeof kinds)[number]) => events.filter((e) => e.kind === kind).length;
  const accepted = repairs.filter((r) => r.verdict === 'ACCEPTED_LOCALLY' && r.patch);
  const incidents = new Set(
    events.filter((e) => e.kind === 'incident' && e.fingerprint).map((e) => e.fingerprint),
  );
  function money(agent: 'echo' | 'skeptic') {
    const amounts = obs.filter((o) => o.agent === agent).map((o) => discrepancy(o.value));
    if (!amounts.length || amounts.some((v) => v === null)) return null;
    return amounts.reduce<number>((sum, value) => sum + value!, 0);
  }
  const decisions = [
    ...new Set(
      events.flatMap((e) => {
        if (e.kind === 'quality_gate' && e.framework?.status !== 'passed')
          return ['Review failed or unavailable framework analysis'];
        return e.kind === 'human_review' ? [e.reason ?? 'Review the local workflow receipt'] : [];
      }),
    ),
  ];
  const active = count(state.activeMs);
  const waiting = count(state.waitingMs);
  if (active === null || waiting === null) throw new Error('Missing timing');
  const stats = {
    active,
    waiting,
    runtime: active + waiting,
    offline: count(state.downtimeMs),
    workflows: countKind('workflow_completed'),
    checkpoints: countKind('checkpoint'),
    scenarios: obs.length,
    configs: new Set(obs.map((o) => o.value.reproduce)).size,
    defects: incidents.size,
    verified: new Set(accepted.map((r) => r.patch)).size,
    reused: countKind('repair_reused'),
    rejected: countKind('candidate_rejected'),
    attempts: countKind('repair_attempt'),
    generated: new Set(repairs.filter((r) => !r.reused && r.patch).map((r) => r.patch)).size,
    tests: repairs.reduce((sum, r) => sum + (r.tests ?? 0), 0),
    checks: obs.filter((o) => o.agent === 'skeptic').length,
    regressions: repairs.filter((r) => r.regression).length,
    failures: countKind('integration_failure'),
    gaps: events.filter((e) => e.gap).length,
    recoveries: countKind('checkpoint_recovery'),
    before: money('echo'),
    after: money('skeptic'),
  };
  return {
    ...info,
    head: hash(state.hash)!,
    events,
    stats,
    decisions,
    diffs: Object.fromEntries(diffs),
    falseFix: maybe(() => falseFix(runs)),
  };
}

export type Campaign = ReturnType<typeof snapshot> & {
  phoneReviews?: import('./phone.ts').PhoneReview[] | null;
  deliveries?: import('./phone.ts').Delivery[];
  rehearsal?: import('./phone.ts').Rehearsal | undefined;
  verification?: import('./integration.ts').Integration | undefined;
};
export type Listing = ReturnType<typeof catalog>;
export type Entry = Campaign['events'][number];
export type Sample = NonNullable<Entry['observation']>;
export type Repair = NonNullable<Entry['repair']>;
