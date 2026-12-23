import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { canonical, contract, scenarios, validate } from '../../verification/contract.ts';
import { agents, configuration, iso, kinds, reason } from './safe.ts';
import type { Campaign } from './data.ts';
import { integrationSchema } from './integration.ts';

// Deny by default even if the local adapter acquires more fields in the future.
// No unrestricted strings, code, JSON blobs, or candidate model content.
const obj = z.strictObject;
const count = z.int().nonnegative();
const optionalCount = count.nullable();
const flag = z.boolean();
const id = z.uuidv4();
const time = z.string().refine((value) => iso(value) === value);
const digest = z.string().regex(/^sha256:[0-9a-f]{64}$/);
const fingerprint = z.string().regex(/^INC-[0-9a-f]{16}$/);
const scenario = z.enum(scenarios);
const rules = z.array(z.enum(Object.keys(contract.invariants)));
const safeReason = z.string().refine((text) => reason(text) === text);
const ledger = obj({
  bookings: optionalCount,
  payments: optionalCount,
  available: optionalCount,
  confirmations: optionalCount,
  paid: optionalCount,
  refunded: optionalCount,
});
const observed = obj({
  scenario,
  seed: count,
  outcome: z.enum(['passed', 'violation', 'harness_error']),
  ms: optionalCount,
  revision: digest.nullable(),
  reproduce: z.string().max(1024),
  violations: rules,
  expected: ledger,
  observed: ledger,
  parameters: obj({
    capacity: count,
    retries: count,
    delayMs: count,
    restarts: count,
    concurrent: count,
    purchases: count,
    cancellations: count,
    conflicts: count,
  }),
}).refine((item) => {
  try {
    validate(item.scenario, item.seed, item.parameters);
    const canonicalCommand = configuration(item.scenario, item.seed, undefined);
    if (item.reproduce === canonicalCommand)
      return isDeepStrictEqual(item.parameters, canonical(item.scenario));
    // The CLI payload must contain ONLY the exact validated numeric configuration.
    const encoded = item.reproduce.split(' ').at(-1)!;
    const input = JSON.parse(Buffer.from(encoded, 'base64url').toString());
    return (
      isDeepStrictEqual(input, item.parameters) &&
      item.reproduce === configuration(item.scenario, item.seed, input)
    );
  } catch {
    return false;
  }
});
const repair = obj({
  fingerprint,
  verdict: z.enum(['ACCEPTED_LOCALLY', 'REJECTED', 'BLOCKED', 'REQUIRES_HUMAN_REVIEW']),
  source: id.nullable(),
  attempt: optionalCount,
  revision: digest.nullable(),
  patch: digest.nullable(),
  reasons: z.array(safeReason),
  reused: flag,
  regression: flag,
  tests: optionalCount,
  passed: flag.nullable(),
  typecheck: flag.nullable(),
  failed: optionalCount,
});
const agent = z.enum(agents).nullable();
const event = obj({
  seq: count,
  at: time,
  run: id,
  kind: z.enum(kinds),
  agent,
  scenario: scenario.nullable(),
  step: z
    .string()
    .regex(/^(?:scout|echo|mender|skeptic)(?:-(?:INC-[a-f0-9]{16}(?:-(?:reuse|[1-3]))?|SC-00[1-8]))?$/)
    .nullable(),
  gap: flag,
  intervalMs: optionalCount,
  mode: z.enum(['processing', 'waiting', 'offline']).nullable(),
  handoffFrom: agent,
  reason: safeReason.nullable(),
  focus: scenario.nullable(),
  fingerprint: fingerprint.nullable(),
  observation: observed.nullable(),
  incidentScenarios: z.array(scenario.nullable()),
  integration: z.enum(['Ollama', 'SonarQube Cloud', 'Gemma', 'fixture']).nullable(),
  repair: repair.nullable(),
  framework: obj({
    revision: z.string().regex(/^[0-9a-f]{40}$/),
    analysis: z.uuid(),
    status: z.enum(['passed', 'failed', 'unknown']).nullable(),
  }).nullable(),
});
const recording = obj({
  id,
  smoke: flag,
  rehearsal: obj({ decided: time, revision: digest }).optional(),
  verification: integrationSchema.optional(),
  status: z.enum(['completed', 'stopped', 'review']),
  started: time,
  updated: time,
  target: count,
  sequence: count,
  head: digest,
  stats: obj({
    active: count,
    waiting: count,
    runtime: count,
    offline: optionalCount,
    workflows: count,
    checkpoints: count,
    scenarios: count,
    configs: count,
    defects: count,
    verified: count,
    reused: count,
    rejected: count,
    attempts: count,
    generated: count,
    tests: count,
    checks: count,
    regressions: count,
    failures: count,
    gaps: count,
    recoveries: count,
    before: optionalCount,
    after: optionalCount,
  }),
  decisions: z.array(z.union([safeReason, z.literal('Review the local workflow receipt')])),
  diffs: obj({}),
  events: z.array(event).min(2),
  falseFix: obj({
    id,
    revision: digest.nullable(),
    status: z.literal(201),
    expected: z.literal(409),
    payments: optionalCount,
    violations: rules,
    accepted: obj({
      id,
      revision: digest,
      status: z.literal(409),
      payments: optionalCount,
      tests: optionalCount,
    }).nullable(),
  }).nullable(),
});

export function validateRecording(input: unknown): Campaign {
  const c = recording.parse(input);
  const final = c.events.at(-1)!;
  if (c.rehearsal) {
    const { decided, revision } = c.rehearsal;
    if (
      c.status !== 'completed' ||
      decided <= c.updated ||
      !c.events.some(
        ({ repair: r }) =>
          r?.revision === revision &&
          r.verdict === 'ACCEPTED_LOCALLY' &&
          r.passed &&
          r.typecheck &&
          !r.regression,
      )
    )
      throw new Error('Unmatched rehearsal');
  }
  const expected = { completed: 'campaign_completed', stopped: 'campaign_stopped', review: 'human_review' };
  if (
    c.events[0]?.kind !== 'campaign_started' ||
    c.events.length !== c.sequence ||
    c.events.some((e, i) => e.seq !== i + 1) ||
    final.kind !== expected[c.status] ||
    final.at !== c.updated ||
    c.stats.runtime !== c.stats.active + c.stats.waiting ||
    c.stats.scenarios !== c.events.filter((e) => e.observation).length ||
    c.stats.workflows !== c.events.filter((e) => e.kind === 'workflow_completed').length ||
    c.stats.tests !== c.events.reduce((n, e) => n + (e.repair?.tests ?? 0), 0)
  )
    throw new Error('Inconsistent recording');
  return c;
}
export function publicRecording(
  c: Campaign,
  rehearsal?: Campaign['rehearsal'],
  verification?: Campaign['verification'],
) {
  return validateRecording({
    id: c.id,
    smoke: c.smoke,
    ...(rehearsal ? { rehearsal } : {}),
    ...(verification ? { verification } : {}),
    status: c.status,
    started: c.started,
    updated: c.updated,
    target: c.target,
    sequence: c.sequence,
    head: c.head,
    events: c.events,
    stats: c.stats,
    decisions: c.decisions,
    falseFix: c.falseFix,
    diffs: {},
  });
}
