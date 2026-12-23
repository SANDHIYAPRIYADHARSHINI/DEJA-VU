import { project, type Candidate, type CandidateGate } from '../../src/integrations/sonar-cloud.ts';
import { scenarios } from '../../verification/contract.ts';
import { maxAttempts } from '../corrections.ts';
import { verified } from '../files.ts';
import type { Attempt } from '../mender.ts';
import { evaluate, type Verdict } from '../skeptic.ts';

export const blockers = ['Tirion provenance', 'Scenario checks', 'Regression suite', 'Typecheck',
  'Scope and source', 'Exact candidate gate', 'Release approval'] as const;
export type Approval = { kind: 'release'; revision: string; analysisId: string | null; decided: string;
  pullRequest?: string; analyzed?: string };

// A PR UUID identifies the PR, not one analysis. Bind ID-less PR responses to the
// re-read analyzed commit + PR number + Cloud analysis time, including on approval.
export function gateReference(g: CandidateGate) {
  if (g.pullRequest && /^[1-9]\d{0,9}$/.test(g.pullRequest) && g.analyzed && Number.isFinite(Date.parse(g.analyzed)))
    return `PR-${g.pullRequest}-${Date.parse(g.analyzed)}`;
  return g.analysisId;
}
export type Verification = { candidate: Candidate; attempt: Attempt; verdict: Verdict; scope: boolean };

export function verifiedProposal(a: Attempt) {
  return a.status === 'proposed' && a.exitCode === 0 && a.modelSteps === 1 && !!a.proposalJson &&
    a.baselineRevision === verified && [a.patchDigest, a.responseDigest, a.candidateRevision].every(
      value => typeof value === 'string' && /^sha256:[a-f0-9]{64}$/.test(value));
}

export function currentGate(c: Candidate, g: CandidateGate, now = Date.now()) {
  const analyzed = Date.parse(g.analyzed ?? '');
  const checked = Date.parse(g.checked);
  return g.project === project && /^branch-dv-[a-f0-9]{32}$/.test(c.branch) && g.branch === c.branch &&
    /^[a-f0-9]{40}$/.test(c.revision) && g.revision === c.revision && !!gateReference(g) &&
    (g.pullRequest === undefined || /^[1-9]\d{0,9}$/.test(g.pullRequest)) &&
    (g.analysisId === null || /^[\w-]{1,128}$/.test(g.analysisId)) && analyzed >= Date.parse(c.created) - 1000 &&
    analyzed <= checked + 60000 && checked <= now && now - checked <= 300000 && !g.limitation;
}

// Only called after re-auditing the attempt, persisted ledgers, verifier tree and Git object.
// No caller of this decision can merge, push, deploy, or turn a review click into an approval.
export function release(v: Verification, gate: CandidateGate, approval?: Approval, now = Date.now()) {
  const { candidate, attempt, verdict, scope } = v;
  const suite = verdict.regressions;
  const accepted = evaluate(verdict.results, suite).outcome === 'ACCEPTED_LOCALLY';
  const checks = [
    verifiedProposal(attempt),
    verdict.results.length === scenarios.length && scenarios.every(id => verdict.results.some(e =>
      e.scenarioId === id && e.applicationRevision === attempt.candidateRevision && e.harnessPassed &&
      e.outcome === 'passed' && !e.violatedInvariants.length)),
    suite?.passed === true && suite.tests > 0 && !suite.failedTests && !suite.failures?.length,
    suite?.typecheck === true,
    scope === true && accepted && verdict.outcome === 'ACCEPTED_LOCALLY' && attempt.changedFiles.join() === 'sample-app/store.ts',
    gate.status === 'passed' && currentGate(candidate, gate, now),
    approval?.kind === 'release' && approval.revision === candidate.revision && approval.analysisId === gate.analysisId &&
      approval.pullRequest === gate.pullRequest && (!gate.pullRequest || approval.analyzed === gate.analyzed) &&
      Date.parse(approval.decided) >= Date.parse(gate.analyzed ?? '') && Date.parse(approval.decided) <= now,
  ];
  const missing = blockers.filter((_, index) => !checks[index]);
  return { eligible: missing.length === 0, missing };
}

// Preserve the existing stricter three total generation budget, including local rejections.
export function correction(generation: number, target: Candidate, gate: CandidateGate, now = Date.now()) {
  if (!Number.isInteger(generation) || generation < 1 || generation >= maxAttempts ||
      gate.status !== 'failed' || !currentGate(target, gate, now) || !gate.findings.length) return [];
  return gate.findings.map(issue => `SonarQube ${gateReference(gate)} on ${target.revision}: ${issue}`);
}
