import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { contract, scenarios, type Scenario } from '../../verification/contract.ts';
import { directory, read, regular, runPath, save, storage, uuid, verified } from '../files.ts';
import type { groupIncidents } from '../agents.ts';
import { maxAttempts } from '../corrections.ts';
import { reconcile, type Attempt } from '../mender.ts';
import { confirmAcceptance, type Configuration, type Evidence, type Verdict } from '../skeptic.ts';

export type Incident = ReturnType<typeof groupIncidents>[number];
export type Source = { runId: string; number: number };
export type Review = {
  source: Source; runId: string; at: string; reused: boolean; status: Attempt['status'];
  candidateRevision: string | null; patchDigest: string | null; verdict: Verdict['outcome'];
  reasons: string[]; regressions: Verdict['regressions'] | null; regression: boolean;
};
export type Knowledge = {
  fingerprint: string; applicationRevision: string; contractId: string; violatedInvariants: string[];
  triggers: (Configuration & { reproduce: string; bookingRun: string })[];
  attempts: Review[]; rejectedDigests: string[]; compatible: Source | null; lastCheck: Review | null; lastVerifiedAt: string | null;
  escalation: string | null;
};

function valid(id: string) {
  if (!/^INC-[a-f0-9]{16}$/.test(id)) throw new Error('Invalid incident fingerprint');
  return id;
}

export function location(id: string, source: Source) {
  if (!Number.isInteger(source.number) || source.number < 1 || source.number > maxAttempts) throw new Error('Invalid attempt');
  return join(runPath(source.runId), `${valid(id)}-${source.number}`);
}

export function configuration({ scenarioId, seed, parameters }: Evidence): Configuration {
  return { scenarioId, seed, ...(parameters && { parameters }) };
}

export function remember(incident: Incident): Knowledge {
  return { fingerprint: valid(incident.id), applicationRevision: incident.applicationRevision, contractId: incident.contractId,
    violatedInvariants: incident.violatedInvariants, triggers: incident.evidence.map((e, i) => ({ ...configuration(e),
      reproduce: incident.reproduce[i]!, bookingRun: e.runId })), attempts: [], rejectedDigests: [], compatible: null,
    lastCheck: null, lastVerifiedAt: null, escalation: null };
}

export function memory(base: string) {
  const dir = directory(join(directory(base), 'memory'), true);
  const file = (id: string) => join(dir, `${valid(id)}.json`);
  function load(id: string): Knowledge | null {
    if (!regular(file(id), true)) return null;
    const known: Knowledge = JSON.parse(read(file(id)));
    if (known.fingerprint !== id || known.contractId !== contract.id || known.applicationRevision !== verified ||
        known.attempts.length > maxAttempts) throw new Error('Incompatible repair memory');
    return known;
  }
  function risks() {
    const ids = new Set<Scenario>();
    for (const entry of readdirSync(dir).filter(name => name.endsWith('.json'))) {
      for (const trigger of load(entry.slice(0, -5))!.triggers) {
        if (scenarios.includes(trigger.scenarioId)) ids.add(trigger.scenarioId);
      }
    }
    return [...ids];
  }
  return { load, risks, store: (known: Knowledge) => save(file(known.fingerprint), known) };
}

// Historical host runs are read-only. Revalidate their persisted ledgers, scope,
// guard and regressions before using a proposal, never a summary alone.
export function historical(id: string, invalid: (runId: string) => void): Source | null {
  for (const runId of readdirSync(storage()).filter(name => uuid.test(name))) {
    try {
      const dir = runPath(runId);
      const path = join(dir, 'verdicts.json');
      if (!regular(path, true) || !regular(join(dir, 'run.json'), true)) continue;
      const config = JSON.parse(read(join(dir, 'run.json')));
      if (config.runId !== runId || config.mode !== 'host' || config.revision !== verified ||
          config.context?.contract?.id !== contract.id) continue;
      for (const result of JSON.parse(read(path))) {
        if (result.incidentId !== id || result.verdict?.outcome !== 'ACCEPTED_LOCALLY') continue;
        const source = { runId, number: result.number };
        const folder = location(id, source);
        const attempt = reconcile(folder);
        if (!attempt?.proposalJson || attempt.candidateRevision !== result.candidateRevision) throw new Error('Invalid receipt');
        confirmAcceptance(folder, attempt, result.verdict);
        return source;
      }
    } catch { invalid(runId); }
  }
  return null;
}

export function legacyTestOnly(review: Review) {
  return review.reused === true && review.status === 'proposed' && review.verdict === 'REJECTED' &&
    review.regression === false && review.reasons.length === 1 && review.reasons[0] === 'Automated tests failed' &&
    review.regressions?.typecheck === true && review.regressions.passed === false && review.regressions.failures === undefined;
}

// Pre-diagnostic campaigns could retire a proven host patch on a test-only
// rejection and then exhaust all generation slots. Permit one verification,
// not a new generation or an acceptance, against the corrected harness.
export function legacyRecheck(known: Knowledge, invalid: (runId: string) => void): Review | null {
  const last = known.lastCheck;
  if (known.compatible || known.escalation !== 'Unsafe proposal or attempt limit' || !last || last.reused ||
      known.attempts.length !== maxAttempts || known.attempts.some(a => !['invalid', 'proposed'].includes(a.status) ||
        a.verdict !== 'REJECTED' || a.runId !== last.runId)) return null;
  const path = join(runPath(last.runId), `review-${valid(known.fingerprint)}-reuse.json`);
  if (!regular(path, true)) return null;
  const prior: Review & { fingerprint: string } = JSON.parse(read(path));
  if (prior.fingerprint !== known.fingerprint || prior.runId !== last.runId || !legacyTestOnly(prior) ||
      !prior.patchDigest || !known.rejectedDigests.includes(prior.patchDigest)) return null;
  const source = historical(known.fingerprint, invalid);
  return source && source.runId === prior.source.runId && source.number === prior.source.number ? prior : null;
}

export function record(known: Knowledge, review: Review) {
  if (!review.reused && !known.attempts.some(item => item.runId === review.runId && item.source.number === review.source.number)) {
    if (known.attempts.length >= maxAttempts) throw new Error('Attempt budget exhausted');
    known.attempts.push(review);
  }
  known.lastCheck = review;
  if (review.verdict === 'ACCEPTED_LOCALLY') {
    known.compatible = review.source;
    known.lastVerifiedAt = review.at;
    known.escalation = null;
  } else if (review.verdict === 'REJECTED') {
    known.compatible = null;
    if (review.patchDigest && !known.rejectedDigests.includes(review.patchDigest)) known.rejectedDigests.push(review.patchDigest);
    if (review.status === 'unsafe' || known.attempts.length >= maxAttempts) known.escalation = 'Unsafe proposal or attempt limit';
  } else if (review.status === 'uncertain' || review.status === 'unsafe') {
    known.escalation = 'Uncertain or unsafe attempt: inspect before further generation';
  } else if (review.status === 'proposed') {
    known.compatible = review.source; // retry verification, never regenerate on an infrastructure block
  }
  return known;
}
