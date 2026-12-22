import { renameSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { FrameworkGate } from '../../src/integrations/sonar-cloud.ts';
import { directory, regular, save } from '../files.ts';
import { campaignPath, events, stateOf, type Event, type State } from './storage.ts';
import type { observation } from './observation.ts';
import type { Review } from './memory.ts';

type Observation = ReturnType<typeof observation>;
type Replay = { runId: string; sequence: number; before: Observation; reproduce: string; after: Observation[] };
type Defect = { fingerprint: string; firstSeen: string; violatedInvariants: string[]; occurrences: number;
  replay: string; example: Replay; latest: Replay };
type Repair = Review & { fingerprint: string; after: Observation[] };

function financial(obs: Observation) {
  if (!obs.observed) return 0;
  const { paidPaise, refundedPaise } = obs.observed;
  return Math.abs((paidPaise! - refundedPaise!) - (obs.expected.paidPaise - obs.expected.refundedPaise));
}

function key(obs: Observation) {
  return JSON.stringify([obs.scenarioId, obs.seed, obs.parameters]);
}

export function aggregate(state: State, rows: Event[]) {
  const unique = new Set<string>();
  const verified = new Set<string>();
  const generated = new Set<string>();
  const decisions = new Set<string>();
  const candidates = new Set<string>();
  const repairs: Repair[] = [];
  const incidents = new Map<string, Defect>();
  const replay = new Map<string, Replay[]>();
  const framework: FrameworkGate[] = [];
  const timeline = [];
  let scenariosExecuted = 0, regressionChecks = 0, regressionTests = 0, repairAttempts = 0;
  let simulatedBaselinePaise = 0, simulatedCandidatePaise = 0, reusedRepairs = 0, integrationFailures = 0;
  for (const row of rows) {
    const { sequence, timestamp, event, runId, durationMs, gap, data, mode } = row;
    timeline.push({ sequence, timestamp, runId, event, durationMs, gap, mode, quiet: row.quiet, continuity: row.continuity, agent: data.agent,
      scenarioId: data.scenarioId, fingerprint: data.fingerprint, outcome: data.verdict ?? data.outcome,
      limitation: data.limitation, reason: data.reason });
    if (event === 'quality_gate') {
      const gate = data.framework as FrameworkGate;
      framework.push(gate);
      if (gate.gate !== 'passed') decisions.add('Review failed or unavailable framework analysis');
    }
    if (event === 'integration_failure') integrationFailures++;
    if (event === 'human_review') decisions.add(String(data.reason));
    if (event === 'database_observation') {
      const observation = data as Observation;
      scenariosExecuted++;
      unique.add(key(observation));
      if (data.agent === 'skeptic') {
        regressionChecks++;
        simulatedCandidatePaise += financial(observation);
      } else simulatedBaselinePaise += financial(observation);
    }
    if (event === 'incident') {
      const fingerprint = String(data.fingerprint);
      if (!/^INC-[a-f0-9]{16}$/.test(fingerprint)) throw new Error('Invalid incident reference');
      const entries = (data.before as Observation[]).map((before, i): Replay => ({ runId, sequence, before,
        reproduce: (data.reproduce as string[])[i]!, after: [] }));
      const all = replay.get(fingerprint) ?? [];
      all.push(...entries);
      replay.set(fingerprint, all);
      const item = incidents.get(fingerprint) ?? { fingerprint, firstSeen: timestamp, occurrences: 0,
        replay: `replay/${fingerprint}.json`, violatedInvariants: [], example: entries[0]!, latest: entries[0]! };
      item.occurrences++;
      item.latest = entries[0]!;
      item.violatedInvariants = [...new Set([...item.violatedInvariants, ...data.violatedInvariants as string[]])];
      incidents.set(fingerprint, item);
    }
    if (event === 'repair_reused') reusedRepairs++;
    if (event === 'repair_attempt') {
      repairAttempts++;
      if (data.patchDigest) generated.add(String(data.patchDigest));
    }
    if (data.candidateRevision) candidates.add(String(data.candidateRevision));
    if (data.verdict) {
      const repair = data as Repair;
      repairs.push(repair);
      if (event === 'verification_passed' && repair.patchDigest) verified.add(repair.patchDigest);
      regressionTests += repair.regressions?.tests ?? 0;
      const entries = replay.get(repair.fingerprint) ?? [];
      for (const after of repair.after) {
        const pair = entries.findLast(item => item.runId === runId && key(item.before) === key(after));
        if (pair) pair.after.push(after);
      }
    }
  }
  const summary = { title: 'The Morning After', campaignId: state.campaignId, status: state.status,
    startedAt: state.startedAt, finishedAt: state.status === 'running' ? null : state.updatedAt,
    wallMs: Date.parse(state.updatedAt) - Date.parse(state.startedAt), targetMs: state.targetMs,
    autonomousRuntimeMs: state.activeMs + state.waitingMs, activeProcessingMs: state.activeMs, waitingMs: state.waitingMs,
    downtimeOrUnobservedMs: state.downtimeMs, inactivityGaps: state.gaps, recoveryCount: state.recoveries,
    workflowsCompleted: state.iteration, scenariosExecuted, uniqueConfigurations: unique.size, distinctDefects: incidents.size,
    regressionChecks, regressionTests, repairAttempts, newlyGeneratedRepairs: generated.size, reusedRepairs,
    rejectedProposals: repairs.filter(r => r.verdict === 'REJECTED').length, verifiedRepairs: verified.size,
    regressions: repairs.filter(r => r.regression).length, integrationFailures,
    simulatedFinancialDiscrepancies: { currency: 'INR', unit: 'paise', simulatedBaselinePaise, simulatedCandidatePaise },
    framework, candidateRemote: [...candidates].map(candidateRevision => ({ candidateRevision, gate: 'unknown',
      limitation: 'Unpublished isolated source digest; no analyzed Git commit or candidate branch available' })),
    humanApproval: 'not granted', mergeEligible: false, outstandingHumanDecisions: [...decisions] };
  return { summary, timeline, incidents: [...incidents.values()], repairs, replay };
}

export function report(base: string, id: string) {
  const state = stateOf(base, id);
  const dir = campaignPath(base, id);
  const rows = events(dir, state).slice(0, state.sequence);
  const { summary: s, incidents, timeline, repairs, replay } = aggregate(state, rows);
  const folder = directory(join(dir, 'replay'), true);
  for (const [fingerprint, cases] of replay) save(join(folder, `${fingerprint}.json`), cases);
  save(join(dir, 'summary.json'), s);
  save(join(dir, 'timeline.json'), timeline);
  save(join(dir, 'incidents.json'), incidents);
  save(join(dir, 'repairs.json'), repairs);
  const body = [`# ${s.title}`, '', `Campaign ${id} · ${s.status}`, `${s.startedAt} → ${s.finishedAt ?? 'in progress'}`, '',
    `Processing ${s.activeProcessingMs} ms · waiting ${s.waitingMs} ms · offline or unobserved ${s.downtimeOrUnobservedMs} ms.`,
    `${s.recoveryCount} recoveries; ${s.inactivityGaps} possible suspensions. No claim of uninterrupted execution.`, '',
    `${s.scenariosExecuted} scenarios, ${s.uniqueConfigurations} configurations, ${s.distinctDefects} distinct defects.`,
    `${s.regressionChecks} candidate scenario checks, ${s.regressionTests} automated test cases, ${s.regressions} regressions.`,
    `${s.repairAttempts} attempts, ${s.newlyGeneratedRepairs} new patches, ${s.reusedRepairs} reuses, ${s.rejectedProposals} rejections, ${s.verifiedRepairs} distinct locally verified patches.`, '',
    'Simulated only: absolute net discrepancies across fixtures (not real transactions or savings).',
    `Baseline ${s.simulatedFinancialDiscrepancies.simulatedBaselinePaise} paise; candidate ${s.simulatedFinancialDiscrepancies.simulatedCandidatePaise} paise.`, '',
    ...incidents.map(i => `- [${i.fingerprint}](${i.replay}): ${i.violatedInvariants.join(', ')} (${i.occurrences} investigations)`), '',
    ...s.framework.map(g => `Framework main: ${g.project} @ ${g.revision ?? 'unknown'} — ${g.gate}. ${g.limitation ?? ''}`),
    'Isolated candidates: no remote commit analysis or human approval. Not eligible for merge.', '',
    '## Human review', ...s.outstandingHumanDecisions.map(d => `- ${d}`), ''].join('\n');
  const path = join(dir, 'morning-report.md');
  regular(path, true);
  const temp = `${path}.${randomUUID()}.tmp`;
  writeFileSync(temp, body, { flag: 'wx', mode: 0o600 });
  renameSync(temp, path);
  return s;
}
