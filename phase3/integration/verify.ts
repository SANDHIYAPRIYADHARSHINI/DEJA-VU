import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { isDeepStrictEqual } from 'node:util';
import { candidateGate, type CandidateGate, type Candidate } from '../../src/integrations/sonar-cloud.ts';
import { newRun, runScenario } from '../../verification/run.ts';
import { analyst, groupIncidents, investigation, survey } from '../agents.ts';
import { historical, location, type Incident, type Source } from '../campaign/memory.ts';
import { maxAttempts } from '../corrections.ts';
import { baseline, directory, read, regular, root, runPath, save } from '../files.ts';
import { activity, drive, prior, type Step } from '../journal.ts';
import { audit, executionMode, mend, reconcile, type Attempt } from '../mender.ts';
import { confirmAcceptance, confirmBaseline, verifyAttempt, type Verdict } from '../skeptic.ts';
import { repairEvidence } from '../workflow.ts';
import { baseRevision, commitCandidate } from './candidate.ts';
import { blockers, correction, gateReference, release, verifiedProposal, type Approval, type Verification } from './release.ts';

const now = () => new Date().toISOString();
type Config = { id: string; base: string; reuse: boolean; started: string };
type Round = { source: Source | null; attempt: Attempt; finished: string };
function evidence(round: Round, verdict: Verdict, candidate?: Candidate, remote?: CandidateGate) {
  const { source, attempt, finished } = round;
  const suite = verdict.regressions;
  return {
    origin: source ? 'reused' : 'fresh', source: source?.runId ?? null, finished,
    proposal: attempt.status, patch: attempt.patchDigest ?? null, response: attempt.responseDigest ?? null,
    local: verdict.outcome, scenarios: verdict.results.filter(e => e.outcome === 'passed').length,
    tests: suite?.tests ?? null, regression: suite?.passed ?? null, typecheck: suite?.typecheck ?? null,
    revision: candidate?.revision ?? null, remote: remote?.status ?? null, analysis: remote?.analysisId ?? null,
    observed: remote?.revision ?? null, findings: remote?.findings.length ?? 0, checked: remote?.checked ?? null,
    analyzed: remote?.analyzed ?? null, pullRequest: remote?.pullRequest ?? null,
    http: Number(/^HTTP (\d{3}) /.exec(remote?.limitation ?? '')?.[1]) || null,
  };
}

async function approve(path: string, v: Verification, gate: CandidateGate, requested?: string) {
  const saved: Approval | undefined = regular(path, true) ? JSON.parse(read(path)) : undefined;
  if (!requested || saved) return saved;
  const decision = release(v, gate);
  if (requested !== v.candidate.revision || !process.stdin.isTTY || decision.missing.length !== 1 ||
      decision.missing[0] !== 'Release approval') return undefined;
  executionMode('host');
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await prompt.question(`After reviewing the isolated diff and analysis ${gateReference(gate)}, type RELEASE ${requested} to approve eligibility only: `);
    if (answer !== `RELEASE ${requested}`) return undefined;
    const value: Approval = { kind: 'release', revision: requested, analysisId: gate.analysisId, decided: now(),
      ...(gate.pullRequest && gate.analyzed && { pullRequest: gate.pullRequest, analyzed: gate.analyzed }) };
    save(path, value);
    return value;
  } finally { prompt.close(); }
}

function generate(dir: string, incident: Incident, n: number, feedback: string[], patches: string[], reuse: boolean): Round {
  if (reuse) {
    const source = historical(incident.id, () => {});
    if (!source) throw new Error('No verified Tirion history');
    const attempt = reconcile(location(incident.id, source));
    if (!attempt || !verifiedProposal(attempt)) throw new Error('No valid provenance');
    return { source, attempt, finished: now() };
  }
  const attempt = mend(dir, repairEvidence(incident, 'Correct the measured transaction invariant violations.', feedback),
    patches, { number: n, feedback });
  return { source: null, attempt, finished: now() };
}

// Only an accepted feedback handoff is immutable. Always re-read Cloud before release or
// after waiting for publication; an old passing checkpoint is not release authority.
async function refresh(work: string, candidate: Candidate, first: CandidateGate, resume: boolean, n: number) {
  const file = join(work, 'feedback.json');
  if (regular(file, true)) {
    const saved: CandidateGate = JSON.parse(read(file));
    const retry = correction(n, candidate, saved, Date.parse(saved.checked));
    if (!retry.length) throw new Error('Changed feedback');
    return { gate: saved, retry };
  }
  const gate = resume ? await candidateGate(candidate, true) : first;
  const retry = correction(n, candidate, gate);
  if (retry.length) save(file, gate);
  save(join(work, 'cloud.json'), gate);
  return { gate, retry };
}

export async function verify(options: { id?: string; reuse?: boolean; approve?: string }) {
  baseline();
  const id = options.id ?? randomUUID();
  const dir = runPath(id, !options.id);
  const path = join(dir, 'integration.json');
  const base = baseRevision();
  if (!options.id) save(path, { id, base, reuse: !!options.reuse, started: now() });
  const config: Config = JSON.parse(read(path));
  if (config.id !== id || config.base !== base || typeof config.reuse !== 'boolean') throw new Error('Invalid integration run');
  console.log('Post-campaign integration verification:', id, 'base:', base);
  return drive(id, !!options.id, async driver => {
    const steps: Step[] = [];
    async function stage<T>(key: string, agent: 'scout' | 'echo' | 'mender' | 'skeptic', work: () => Promise<T>) {
      steps.push(activity(key, agent, work));
      return prior<T>(await driver.execute(steps), key);
    }
    const rounds: ReturnType<typeof evidence>[] = [];
    const plan = await stage('scout-integration', 'scout', async () => {
      const context = survey();
      const advice = await analyst(id)('scout', 'priority', 'Choose the riskiest booking scenario. SC-003 crashes after payment; SC-002 retries; SC-008 reuses a request across customers.', context);
      return { selected: investigation(context, advice ?? 'Check SC-003 crash-after-commit and all controls.').selected,
        model: !!advice, at: now() };
    });
    const observations = [];
    for (const scenario of plan.selected) {
      observations.push(await stage(`echo-integration-${scenario}`, 'echo', async () => runScenario(newRun(), scenario, 42)));
    }
    confirmBaseline(observations);
    const incidents = groupIncidents(observations);
    const incident = incidents[0];
    const finish = (state: string, missing: readonly string[] = blockers, approved: string | null = null) => {
      const summary = { id, base, started: config.started, updated: now(), incident: incident?.id ?? null,
        violations: incident?.evidence.length ?? 0, scoutModel: plan.model, rounds, state, missing, approved };
      save(join(dir, 'integration-result.json'), summary);
      const folder = directory(join(root, 'runs', 'integration'), true);
      save(join(folder, 'latest.json'), summary);
      console.log(JSON.stringify(summary, null, 2));
      return summary;
    };
    if (!incident || incidents.length !== 1) return finish('investigate');
    const feedback: string[] = [];
    const patches: string[] = [];
    let parent = base;
    for (let n = 1; n <= maxAttempts; n++) {
      const work = directory(join(dir, `round-${n}`), true);
      const proposal = join(work, 'proposal');
      const reuse = config.reuse && n === 1;
      const delegated = await stage(`mender-delegate-${n}`, 'mender', async () => ({ at: now(), reuse, feedback: [...feedback] }));
      if (!reuse && !reconcile(proposal)) {
        try { executionMode('host'); } catch { return finish('host-required'); }
        save(join(work, 'delegated.json'), delegated);
      }
      const round = await stage(`mender-tirion-${n}`, 'mender', async () => generate(proposal, incident, n, delegated.feedback, patches, reuse));
      const { attempt, source } = round;
      const original = source ? location(incident.id, source) : proposal;
      const review = await stage(`skeptic-verify-${n}`, 'skeptic', async () => ({
        verdict: verifyAttempt(original, attempt, undefined, [], work), at: now(),
      }));
      const { verdict } = review;
      if (attempt.status === 'proposed') audit(original, attempt);
      if (attempt.patchDigest) patches.push(attempt.patchDigest);
      if (verdict.outcome !== 'ACCEPTED_LOCALLY' || !verifiedProposal(attempt)) {
        rounds.push(evidence(round, verdict));
        if (verdict.outcome !== 'REJECTED' || !['proposed', 'invalid'].includes(attempt.status)) return finish('investigate');
        feedback.push(...verdict.reasons);
        if (attempt.proposalJson) feedback.push(`Rejected proposal: ${attempt.proposalJson}`);
        continue;
      }
      confirmAcceptance(original, attempt, verdict, [], work);
      const commit = () => commitCandidate(id, dir, base, parent, original, attempt, review.at);
      // Validate Git access before starting a durable activity: a transient local Git failure
      // must not poison the completed verification epoch. Commit reconstruction is deterministic.
      const observed = commit();
      const candidate = await stage(`skeptic-commit-${n}`, 'skeptic', async () => observed);
      if (!isDeepStrictEqual(observed, candidate)) throw new Error('Candidate drift');
      parent = candidate.revision;
      const remote = await stage(`skeptic-cloud-${n}`, 'skeptic', () => candidateGate(candidate, true));
      const { gate, retry } = await refresh(work, candidate, remote, !!options.id, n);
      if (gate.limitation) console.log('Candidate Cloud:', gate.limitation);
      rounds.push(evidence(round, verdict, candidate, gate));
      if (retry.length) {
        feedback.push(...retry, `Rejected proposal: ${attempt.proposalJson}`);
        continue;
      }
      const v = { candidate, attempt, verdict, scope: true };
      const approval = await approve(join(work, `approval-${gateReference(gate) ?? 'none'}.json`), v, gate, options.approve);
      const decision = release(v, gate, approval);
      const state = decision.eligible ? 'eligible' : gate.status === 'passed' ? 'review' : 'cloud-blocked';
      return finish(state, decision.missing, decision.eligible ? approval!.decided : null);
    }
    return finish('exhausted');
  }, undefined, 'host');
}
