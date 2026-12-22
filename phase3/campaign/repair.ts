import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { analyst, metrics } from '../agents.ts';
import { conflictContract, maxAttempts } from '../corrections.ts';
import { directory, runPath, save } from '../files.ts';
import { audit, mend, reconcile, type Attempt } from '../mender.ts';
import { confirmAcceptance, confirmBaseline, verifyAttempt, type Evidence } from '../skeptic.ts';
import { repairEvidence } from '../workflow.ts';
import { configuration, legacyRecheck, location, record, type Incident, type Knowledge, type Review, type Source, type memory } from './memory.ts';
import { ollama } from './resources.ts';
import type { Ledger } from './storage.ts';
import { observation } from './observation.ts';
import type { Execute } from './workflow.ts';

type Context = { log: Ledger; execute: Execute; known: Knowledge; knowledge: ReturnType<typeof memory>;
  incident: Incident; evidence: Evidence[]; reason: ReturnType<typeof analyst>; disposable: string[] };

async function propose(ctx: Context, source: Source, feedback: string[], digests: string[]) {
  const { incident, log, reason } = ctx;
  const dir = location(incident.id, source);
  const saved = reconcile(dir);
  if (saved) return saved;
  const unavailable = await ollama();
  if (unavailable) {
    log.emit('integration_failure', { integration: 'Ollama', limitation: unavailable });
    return null;
  }
  log.emit('model_requested', { agent: 'mender', source });
  const advice = await reason('mender', `mender-${incident.id}-${source.number}`,
    `Explain the measured defect and how to avoid prior failures. No code. ${conflictContract}`,
    { metrics: metrics(incident.evidence), feedback });
  if (advice) log.emit('model_completed', { agent: 'mender', source });
  if (!advice) {
    log.emit('integration_failure', { agent: 'mender', integration: 'Gemma' });
    return null;
  }
  log.emit('generation_started', { agent: 'mender', source, fingerprint: incident.id });
  return mend(dir, repairEvidence(incident, advice, feedback), digests, { number: source.number, feedback });
}

function candidate(source: Source, known: Knowledge, last: Review | null): Attempt {
  const attempt = reconcile(location(known.fingerprint, source));
  if (!attempt?.proposalJson || attempt.status !== 'proposed' || (last &&
      (last.candidateRevision !== attempt.candidateRevision || last.patchDigest !== attempt.patchDigest))) {
    throw new Error('Changed prior candidate');
  }
  return attempt;
}

function regression(previous: Knowledge, results: Evidence[]) {
  // A newly discovered variant is not proof that a previously passing check regressed.
  return results.some(e => e.outcome === 'violation' && !e.parameters && e.seed === 42) &&
    (!previous.lastCheck || previous.lastCheck.verdict === 'ACCEPTED_LOCALLY');
}

export async function repair(ctx: Context) {
  const { known, knowledge, log, incident, evidence, execute } = ctx;
  const { runId } = log.state;
  const fingerprint = incident.id;
  const extra = evidence.filter(e => e.parameters || e.seed !== 42).map(configuration);
  const feedback = known.attempts.flatMap(a => a.reasons.map(r => `Attempt ${a.source.number}: ${r}`));
  const digests = [...known.rejectedDigests, ...known.attempts.flatMap(a => a.patchDigest ? [a.patchDigest] : [])];
  function escalate(reason: string) {
    log.once(`review-${fingerprint}`, 'human_review', { fingerprint, reason });
  }
  const retry = legacyRecheck(known, source => log.emit('human_review', { source, reason: 'Unusable historical evidence' }));
  if (known.escalation && !retry) return escalate(known.escalation);
  if (retry) log.once(`recheck-${fingerprint}`, 'legacy_verification_requested', { fingerprint, source: retry.source });
  while (retry || known.compatible || known.attempts.length < maxAttempts) {
    const reused = !!(retry || known.compatible);
    const source = retry?.source ?? known.compatible ?? { runId, number: known.attempts.length + 1 };
    const key = `${fingerprint}-${reused ? 'reuse' : source.number}`;
    const dir = location(fingerprint, source);
    const attempt = await execute(`mender-${key}`, 'mender', async () => reused ? candidate(source, known, retry ?? known.lastCheck) :
      propose(ctx, source, feedback, digests));
    if (!attempt) return escalate('Local model unavailable; no repair generated');
    const { candidateRevision = null, patchDigest = null, status } = attempt;
    const identity = { fingerprint, source, reused, status, candidateRevision, patchDigest };
    log.once(`attempt-${key}`, reused ? 'repair_reused' : 'repair_attempt', { ...identity,
      agent: 'mender', modelSteps: reused ? 0 : attempt.modelSteps, diagnostic: attempt.diagnostic });
    if (patchDigest) digests.push(patchDigest);
    const destination = reused ? directory(join(runPath(runId), key), true) : dir;
    const result = await execute(`skeptic-${key}`, 'skeptic', async () => {
      const decision = verifyAttempt(dir, attempt, e => {
        log.once(`${key}-${e.runId}`, 'database_observation', { agent: 'skeptic', ...identity, ...observation(e) });
      }, extra, destination);
      return { decision, at: new Date().toISOString() };
    });
    const { decision, at } = result;
    confirmBaseline(evidence, evidence.map(configuration));
    const accepted = decision.outcome === 'ACCEPTED_LOCALLY';
    if (accepted) confirmAcceptance(dir, attempt, decision, extra, destination);
    else if (status === 'proposed') audit(dir, attempt);
    if (accepted && reused) ctx.disposable.push(join(destination, 'check'));
    const review: Review = { ...identity, at, runId, verdict: decision.outcome, reasons: decision.reasons,
      regressions: decision.regressions ?? null, regression: reused && regression(known, decision.results) };
    save(join(runPath(runId), `review-${key}.json`), review);
    knowledge.store(record(known, review));
    const outcome = accepted ? 'verification_passed' : decision.outcome === 'REJECTED' ? 'candidate_rejected' : 'integration_failure';
    log.once(`verdict-${key}`, outcome, { ...review, fingerprint, agent: 'skeptic',
      after: decision.results.filter(e => incident.evidence.some(b => isDeepStrictEqual(configuration(b), configuration(e)))).map(observation) });
    if (accepted) {
      log.once(`gate-${key}`, 'candidate_quality_gate', { fingerprint, candidateRevision, local: decision.outcome,
        remote: 'unknown', limitation: 'No analyzed candidate commit: isolated source digest only',
        humanApproval: 'not granted', mergeEligible: false });
      return escalate('Candidate needs exact-commit remote analysis and human approval');
    }
    if (retry || outcome === 'integration_failure' || known.escalation) return escalate(known.escalation ?? 'Verification or Tirion unavailable');
    feedback.push(...decision.reasons.map(r => `Rejected ${key}: ${r}`));
    if (attempt.proposalJson) feedback.push(`Rejected proposal (data only, do not repeat): ${attempt.proposalJson}`);
  }
  escalate('Three generation attempts exhausted');
}
