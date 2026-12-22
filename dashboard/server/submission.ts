import { digest } from '../../phase3/files.ts';
import { validateRecording } from './public.ts';

// The submission is not the demo: omit reproductions, full ledger observations,
// static case studies, model content and code. Chain only the public projection.
export function submission(input: unknown) {
  const c = validateRecording(input);
  let previous = '';
  const lines: string[] = [];
  function append(item: Record<string, unknown>) {
    const entry = { campaignId: c.id, ...item, previous };
    const hash = digest(JSON.stringify(entry));
    lines.push(JSON.stringify({ ...entry, hash }));
    previous = hash;
  }
  append({
    kind: 'submission',
    schema: 1,
    recordingType: c.smoke ? 'smoke test' : c.target <= 3600000 ? 'short run' : 'campaign',
    timestamp: c.started,
    startedUtc: c.started,
    targetMs: c.target,
    sourceHead: c.head,
    sourceEvents: c.sequence,
    algorithm: 'SHA-256',
    scope: 'Sanitized historical activity. Human absence and consecutive unattended time are not certified.',
  });
  for (const e of c.events) {
    const r = e.repair;
    append({
      timestamp: e.at,
      sequence: e.seq,
      runId: e.run,
      kind: e.kind,
      agent: e.agent,
      handoffFrom: e.handoffFrom,
      step: e.step,
      intervalMs: e.intervalMs,
      mode: e.mode,
      inactivityGap: e.gap,
      scenario: e.scenario,
      outcome: e.observation?.outcome ?? null,
      incident: e.fingerprint,
      reason: e.reason,
      integration: e.integration,
      framework: e.framework,
      verification: r
        ? {
            revision: r.revision,
            patchDigest: r.patch,
            reused: r.reused,
            verdict: r.verdict,
            attempt: r.attempt,
            reasons: r.reasons,
            tests: r.tests,
            passed: r.passed,
            typecheck: r.typecheck,
            failedTests: r.failed,
            regression: r.regression,
          }
        : null,
    });
  }
  append({
    kind: 'summary',
    timestamp: c.updated,
    finishedUtc: c.updated,
    status: c.status,
    autonomousRuntimeMs: c.stats.runtime,
    processingMs: c.stats.active,
    waitingMs: c.stats.waiting,
    offlineOrUnobservedMs: c.stats.offline,
    inactivityGaps: c.stats.gaps,
    recoveries: c.stats.recoveries,
    workflows: c.stats.workflows,
    checkpoints: c.stats.checkpoints,
    scenarios: c.stats.scenarios,
    uniqueConfigurations: c.stats.configs,
    distinctDefects: c.stats.defects,
    tests: c.stats.tests,
    reuses: c.stats.reused,
    verifiedRepairs: c.stats.verified,
    attempts: c.stats.attempts,
    rejections: c.stats.rejected,
    regressions: c.stats.regressions,
    integrationFailures: c.stats.failures,
    simulatedDiscrepancyPaise: { baseline: c.stats.before, candidate: c.stats.after },
    outstandingHumanDecisions: c.decisions,
    mergeEligible: false,
  });
  return lines.join('\n') + '\n';
}
