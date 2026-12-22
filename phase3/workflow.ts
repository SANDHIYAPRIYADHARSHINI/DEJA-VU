import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { newRun, runScenario } from '../verification/run.ts';
import { contract } from '../verification/contract.ts';
import { logEvent } from '../src/reporting/jsonl.ts';
import { conflictContract, maxAttempts, rejectionHistory } from './corrections.ts';
import { analyst, groupIncidents, investigation, metrics, survey } from './agents.ts';
import { baseline, model, read, runPath, save, verified } from './files.ts';
import { activity, drive, prior, type Notify, type Step } from './journal.ts';
import { audit, executionMode, mend, reconcile, type Attempt, type ExecutionMode } from './mender.ts';
import { confirmAcceptance, confirmBaseline, verdict, verifyAttempt, type Evidence, type Verdict } from './skeptic.ts';

type Plan = ReturnType<typeof investigation>;
type Incident = ReturnType<typeof groupIncidents>[number];
type Echo = { incidents: Incident[]; analysis: string | null };
type Repair = { attempt: Attempt | null; advice: string | null };
type Review = { verdict: Verdict; explanation: string | null; confirmedBaseline: string[] };
const blocked = 'Advisory run: repair execution was not requested; no candidate';


// Keep the same primary evidence as the isolated trial, without triplicating ledger rows in the prompt.
export function repairEvidence(incident: Incident, advice: string, feedback: string[]) {
  const primary = incident.evidence.findIndex(e => e.scenarioId === 'SC-003');
  const index = primary < 0 ? 0 : primary;
  const event = incident.evidence[index];
  const reproduce = incident.reproduce[index];
  if (!reproduce || !event || event.outcome !== 'violation' || event.applicationRevision !== verified) throw new Error('Unverified incident');
  return { reproduce, event, incidentId: incident.id, advice, feedback,
    related: metrics(incident.evidence.filter(e => e.scenarioId !== event.scenarioId)) };
}

export function createWorkflow(mode: ExecutionMode = 'advisory') {
  executionMode(mode);
  baseline();
  const runId = randomUUID();
  const dir = runPath(runId, true);
  save(join(dir, 'run.json'), { runId, mode, startedAt: new Date().toISOString(), model, revision: verified, context: survey() });
  return runId;
}

export async function workflow(runId: string, resume: boolean, notify?: Notify) {
  baseline();
  const dir = runPath(runId);
  const config = JSON.parse(read(join(dir, 'run.json')));
  if (config.runId !== runId || config.revision !== verified || config.model !== model) throw new Error('Run mismatch');
  // Never extend an old epoch with new requirements or overwrite its historical verdict.
  if (config.context?.contract?.id !== contract.id) throw new Error('Historical contract');
  const mode = executionMode(config.mode);
  const repair = mode === 'host' ? mend : undefined;
  const file = join(dir, 'events.jsonl');
  const reason = analyst(runId);
  return drive(runId, resume, async driver => {
    const attempts: Array<Pick<Attempt, 'status' | 'modelSteps' | 'exitCode' | 'durationMs' | 'changedFiles' | 'diagnostic' | 'initialization'> & {
      incidentId: string; number: number; receipt: string | null; patch: string | null; patchDigest: string | null;
      candidateRevision: string | null;
    }> = [];
    const reviews: Review[] = [];
    const start = performance.now();
    let events: Evidence[] = [];
    let incidents: Incident[] = [];
    function summary(outcome: string, pending: string) {
      const state = { runId, model, baselineRevision: verified, startedAt: config.startedAt, updatedAt: new Date().toISOString(),
        replayed: driver.replayed(), outcome, pending, completedScenarios: metrics(events.filter(e => e.harnessPassed)),
        harnessErrors: events.filter(e => !e.harnessPassed).map(e => e.scenarioId), incidentIds: incidents.map(i => i.id),
        mode, repairExecution: repair ? 'enabled' : 'BLOCKED', attempts,
        verification: reviews.map(r => ({ confirmedBaseline: r.confirmedBaseline, outcome: r.verdict.outcome, reasons: r.verdict.reasons,
          results: metrics(r.verdict.results), regressions: r.verdict.regressions })), sonarGate: 'pending', mergeEligible: false };
      save(join(dir, 'summary.json'), state);
      if (outcome !== 'RUNNING') logEvent(file, runId, 'workflow', 'completed', { outcome, durationMs: Math.round(performance.now() - start) });
      return state;
    }
    if (!resume) {
      logEvent(file, runId, 'workflow', 'started');
      summary('RUNNING', 'scout');
    }
    const steps: Step[] = [activity('scout', 'scout', async () => {
      const answer = await reason('scout', 'scout', 'Select the highest-risk scenario by ID and justify it. SC-003 is crash after commit and retry, SC-002 duplicate delivery, SC-007 delayed retry, SC-004 final seat, SC-005 legitimate second purchase, SC-006 cancellation, SC-008 same request ID from a different customer, SC-001 normal.', config.context);
      if (!answer) return null;
      const plan = investigation(config.context, answer);
      save(join(dir, 'plan.json'), plan);
      logEvent(file, runId, 'scout', 'decision', { scenarioId: plan.selected[0]!, reference: 'plan.json' });
      return plan;
    })];
    let results = await driver.execute(steps);
    const plan = prior<Plan | null>(results, 'scout');
    if (!plan) return summary('BLOCKED', 'Restore local Gemma before a new run');
    for (const id of plan.selected) {
      steps.push(activity(`echo-${id}`, 'echo', async previous => {
        const incoming = prior<Plan>(previous, 'scout');
        if (!incoming.selected.includes(id)) throw new Error('Unplanned scenario');
        if (incoming.selected[0] === id) logEvent(file, runId, 'echo', 'handover', { from: 'scout', to: 'echo', reference: 'plan.json' });
        const event = await runScenario(newRun(), id, 42);
        logEvent(file, runId, 'echo', 'scenario', { scenarioId: id, outcome: event.outcome, durationMs: event.durationMs, reference: event.runId });
        return { ...event, error: event.error ? 'harness failure' : undefined };
      }));
    }
    steps.push(activity('echo', 'echo', async previous => {
      const incoming = prior<Plan>(previous, 'scout');
      const evidence = incoming.selected.map(id => prior<Evidence>(previous, `echo-${id}`));
      const records = groupIncidents(evidence);
      save(join(dir, 'incidents.json'), records);
      const analysis = await reason('echo', 'echo', 'Explain the shared cause suggested by these measured outcomes. Distinguish a new purchase from a retry.',
        { plan: incoming.operations, outcomes: metrics(evidence) });
      logEvent(file, runId, 'echo', 'decision', { reference: 'incidents.json', outcome: String(records.length) });
      return { incidents: records, analysis };
    }));
    results = await driver.execute(steps);
    const echo = prior<Echo>(results, 'echo');
    incidents = echo.incidents;
    events = plan.selected.map(id => prior<Evidence>(results, `echo-${id}`));
    if (!echo.analysis || events.some(e => !e.harnessPassed)) return summary('BLOCKED', 'Review Echo model or harness failure');
    if (!incidents.length) return summary('NO_INCIDENTS', 'No repair requested');
    for (const { id } of incidents) {
      if (!/^INC-[a-f0-9]{16}$/.test(id)) throw new Error('Invalid incident identifier');
      for (let n = 1; n <= maxAttempts; n++) {
        const key = `${id}-${n}`;
        const path = join(dir, key);
        const mender = `mender-${key}`;
        const skeptic = `skeptic-${key}`;
        summary('RUNNING', mender);
        steps.push(activity(mender, 'mender', async previous => {
          const incoming = prior<Echo>(previous, 'echo');
          const incident = incoming.incidents.find(i => i.id === id);
          if (!incident) throw new Error('Unknown incident');
          logEvent(file, runId, 'mender', 'handover', { from: n === 1 ? 'echo' : 'skeptic', to: 'mender', incidentId: id, attempt: n });
          const saved = repair && reconcile(path);
          if (saved) {
            logEvent(file, runId, 'mender', 'reconciled', { incidentId: id, attempt: n, outcome: saved.status });
            return { advice: null, attempt: saved };
          }
          const feedback = rejectionHistory(previous, id, n);
          const advice = await reason('mender', mender, `Explain how to correct all previous failures, not just syntax. Identify what the rejected guard missed and distinguish replay, conflict and new purchase. No code. ${conflictContract}`,
            { analysis: incoming.analysis, metrics: metrics(incident.evidence), feedback });
          if (!advice || !repair) {
            logEvent(file, runId, 'mender', 'decision', { incidentId: id, outcome: 'BLOCKED', reference: `${mender}.model.json` });
            return { advice, attempt: null };
          }
          const previousPatches = attempts.flatMap(a => a.patchDigest ? [a.patchDigest] : []);
          const attempt = repair(path, repairEvidence(incident, advice, feedback), previousPatches,
            { number: n, feedback });
          logEvent(file, runId, 'mender', 'repair', { incidentId: id, attempt: n, model,
            outcome: attempt.status, durationMs: attempt.durationMs, modelSteps: attempt.modelSteps,
            ...(attempt.patchDigest && { patch: `${key}/proposal.patch` }) });
          return { advice, attempt };
        }));
        // Commit and expose the proposal before starting potentially long-running verification.
        results = await driver.execute(steps);
        const { attempt } = prior<Repair>(results, mender);
        if (attempt) {
          const { status, modelSteps, exitCode, durationMs, changedFiles, diagnostic } = attempt;
          attempts.push({ incidentId: id, number: n, status, modelSteps, exitCode, durationMs, changedFiles, diagnostic,
            ...(attempt.initialization && { initialization: attempt.initialization }),
            receipt: status === 'uncertain' ? null : `${key}/attempt.json`, patch: attempt.patchDigest ? `${key}/proposal.patch` : null,
            patchDigest: attempt.patchDigest ?? null, candidateRevision: attempt.candidateRevision ?? null });
        }
        summary('RUNNING', skeptic);
        steps.push(activity(skeptic, 'skeptic', async previous => {
          const { advice, attempt } = prior<Repair>(previous, mender);
          logEvent(file, runId, 'skeptic', 'handover', { from: 'mender', to: 'skeptic', incidentId: id, attempt: n });
          let confirmedBaseline: string[] = [];
          try { confirmedBaseline = confirmBaseline(plan.selected.map(s => prior<Evidence>(previous, `echo-${s}`))); }
          catch { /* Unconfirmed evidence blocks any candidate, irrespective of model opinion. */ }
          const decision = !confirmedBaseline.length ? verdict('BLOCKED', ['Baseline evidence mismatch']) :
            attempt ? verifyAttempt(path, attempt, event => logEvent(file, runId, 'skeptic', 'scenario', {
            attempt: n, scenarioId: event.scenarioId, durationMs: event.durationMs, outcome: event.outcome, reference: event.runId,
          })) : verdict('BLOCKED', [advice ? blocked : 'Mender model unavailable']);
          const explanation = await reason('skeptic', skeptic, 'Explain the independent verdict, citing evidence. A missing patch is blocked, not a success. Never claim a remote gate.',
            { outcome: decision.outcome, reasons: decision.reasons, confirmedBaseline, outcomes: metrics(decision.results), tests: decision.regressions });
          logEvent(file, runId, 'skeptic', 'verdict', { incidentId: id, attempt: n, outcome: decision.outcome });
          return { incidentId: id, number: n, candidateRevision: attempt?.candidateRevision ?? null,
            verdict: decision, explanation, confirmedBaseline };
        }));
        results = await driver.execute(steps);
        const review = prior<Review>(results, skeptic);
        reviews.push(review);
        save(join(dir, 'verdicts.json'), reviews);
        const { outcome } = review.verdict;
        try {
          if (outcome === 'ACCEPTED_LOCALLY') {
            if (!attempt || !repair) throw new Error('Missing host repair');
            confirmBaseline(events);
            confirmAcceptance(path, attempt, review.verdict);
          } else if (attempt?.status === 'proposed') audit(path, attempt);
        } catch { return summary('REQUIRES_HUMAN_REVIEW', 'Review changed or missing patch or verification evidence'); }
        if (outcome === 'BLOCKED') return summary(outcome, review.verdict.reasons.includes(blocked)
          ? 'Start a new autonomous:host run in host PowerShell for repair' : 'Review integration and verification diagnostics');
        if (outcome === 'REQUIRES_HUMAN_REVIEW' || attempt?.status === 'unsafe' || !review.explanation) {
          return summary('REQUIRES_HUMAN_REVIEW', 'Check attempt and verification evidence');
        }
        if (outcome === 'ACCEPTED_LOCALLY') return summary(outcome, 'Human approval and remote SonarQube for the exact revision required');
      }
    }
    return summary('REQUIRES_HUMAN_REVIEW', 'Repair attempt limit reached');
  }, notify, mode);
}
