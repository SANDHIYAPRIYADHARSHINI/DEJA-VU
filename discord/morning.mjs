import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { root, uuid } from '../phase3/files.ts';
import { stateOf } from '../phase3/campaign/storage.ts';
import { reported } from './dispatch.mjs';
export { deliver } from './dispatch.mjs';

export function eligible(state, since) {
  return (
    ['running', 'completed', 'review', 'stopped'].includes(state.status) &&
    state.targetMs >= 6 * 3600000 &&
    (state.status === 'running' || Date.parse(state.updatedAt) >= since)
  );
}

export function discover(db, channel, now = Date.now(), base = join(root, 'runs', 'campaigns')) {
  db.prepare('INSERT OR IGNORE INTO subscriptions VALUES(?,?)').run(channel, now);
  const { since } = db.prepare('SELECT since FROM subscriptions WHERE channel=?').get(channel);
  const pending = db.prepare(
    "SELECT 1 FROM reviews WHERE channel=? AND campaign=? AND mode='live' AND message IS NULL",
  );
  const ids = [];
  for (const id of readdirSync(base).filter((id) => uuid.test(id))) {
    if (reported(db, channel, id, 'live') && !pending.get(channel, id)) continue;
    try {
      if (eligible(stateOf(base, id), since)) ids.push(id);
    } catch {
      console.warn('Skipping unreadable campaign state. Will retry.');
    }
  }
  return ids;
}

export function cash(n) {
  return Number.isSafeInteger(n)
    ? (n / 100).toLocaleString('en-IN', {
        style: 'currency',
        currency: 'INR',
        minimumFractionDigits: 0,
      })
    : 'unavailable';
}

function counts(decisions) {
  const approved = decisions.filter((d) => d.decision === 'approve').length;
  const rejected = decisions.filter((d) => d.decision === 'reject').length;
  return { approved, rejected, pending: decisions.length - approved - rejected };
}

export function nextSteps(s, decisions = []) {
  const { pending, rejected } = counts(decisions);
  const next = [];
  if (
    s.status !== 'completed' ||
    s.integrationFailures ||
    s.regressions ||
    s.inactivityGaps ||
    s.recoveryCount
  )
    next.push('Inspect the run log for interruptions or failures.');
  if (rejected) next.push('Revisit rejected repairs.');
  if (pending) next.push('Review the pending Discord cards.');
  if (s.verifiedRepairs)
    next.push('Check the exact candidate commit in SonarQube and obtain release approval before merging.');
  else if (s.distinctDefects || s.rejectedProposals)
    next.push('Investigate unresolved defects in Repair Lab.');
  else if (s.outstandingHumanDecisions?.length)
    next.push('Check the local report for outstanding decisions.');
  else if (!next.length) next.push('No follow-up flagged.');
  return next.join(' ');
}

export function report(s, issues = [], decisions = []) {
  const f = s.simulatedFinancialDiscrepancies;
  const num = (n) => n.toLocaleString('en-IN');
  const minutes = Math.floor(s.autonomousRuntimeMs / 60000);
  const findings = [];
  if (issues.includes('identicalRetry'))
    findings.push('repeat requests failed to return the original booking');
  if (issues.includes('requestConflict')) findings.push('conflicting requests failed the conflict check');
  const problems =
    s.integrationFailures ||
    s.regressions ||
    s.inactivityGaps ||
    s.rejectedProposals ||
    (s.distinctDefects && !s.verifiedRepairs);
  const state =
    {
      completed: problems ? 'Completed • issues recorded' : 'Completed',
      running: 'In progress',
      review: 'Incomplete • needs investigation',
      stopped: 'Incomplete • stopped',
    }[s.status] ?? 'Incomplete • status unknown';
  const { approved, rejected, pending } = counts(decisions);
  return [
    '**DÉJÀ VU  •  Morning Report**  —  ' + state,
    s.startedAt.slice(0, 16).replace('T', ' ') +
      (s.finishedAt ? ' → ' + s.finishedAt.slice(0, 16).replace('T', ' ') : '') +
      ' UTC  ·  ' +
      Math.floor(minutes / 60) +
      'h ' +
      (minutes % 60) +
      'm recorded  ·  ' +
      num(s.workflowsCompleted) +
      ' workflows',
    '**What happened**',
    'Distinct defects: ' + s.distinctDefects + (findings.length ? ' — ' + findings.join(' and ') + '.' : ''),
    num(s.scenariosExecuted) +
      ' scenario executions across ' +
      num(s.uniqueConfigurations) +
      ' configurations.',
    '**What changed**',
    'New patches: ' +
      s.newlyGeneratedRepairs +
      '  ·  Repair reuses: ' +
      s.reusedRepairs +
      '  ·  Locally verified: ' +
      s.verifiedRepairs +
      '.',
    s.regressionChecks
      ? 'Simulated payment discrepancy, baseline → candidates: ' +
        cash(f.simulatedBaselinePaise) +
        ' → ' +
        cash(f.simulatedCandidatePaise) +
        '.'
      : 'No candidate comparison available.',
    '**Checks**',
    num(s.regressionTests) +
      ' test executions  ·  Rejected proposals: ' +
      s.rejectedProposals +
      '  ·  Regressions: ' +
      s.regressions,
    'Integration failures: ' +
      s.integrationFailures +
      '  ·  Gaps: ' +
      s.inactivityGaps +
      '  ·  Recoveries: ' +
      s.recoveryCount,
    `Checkpoints: ${s.checkpoints ?? 'unknown'} · Offline/unobserved: ${s.downtimeOrUnobservedMs ?? 'unknown'} ms`,
    '**Your next step**',
    decisions.length
      ? 'Discord reviews at handover: ' +
        approved +
        ' approved for review, ' +
        rejected +
        ' rejected, ' +
        pending +
        ' pending.'
      : '',
    nextSteps(s, decisions),
    'No merge authorized.  ·  Campaign `' + s.campaignId + '`',
  ]
    .filter(Boolean)
    .join('\n');
}

export function reviewCounts(db, campaign, channel, mode) {
  return db
    .prepare('SELECT decision FROM reviews WHERE campaign=? AND channel=? AND mode=? AND message IS NOT NULL')
    .all(campaign, channel, mode);
}
