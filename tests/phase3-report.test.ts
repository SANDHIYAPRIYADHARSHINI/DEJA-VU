import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { runPath, save } from '../phase3/files.ts';
import { attemptReport, statusReport, verdictReport } from '../phase3/report.ts';

const privateText = 'private-fixture-value';
const incidentId = 'INC-0123456789abcdef';
const hidden = { token: privateText, database: privateText, guard: privateText, proposalJson: privateText,
  replies: [{ body: { customerId: privateText } }], explanation: privateText, reasons: [privateText] };
const result = { ...hidden, scenarioId: 'SC-008', outcome: 'violation', expected: { bookings: 1 },
  observed: { bookings: 2, available: 8, rows: hidden }, violatedInvariants: ['requestConflict', privateText] };
const attempt = { ...hidden, number: 1, status: 'proposed', modelSteps: 1, incidentId,
  diagnostic: [`MARKDOWN_WRAPPED_JSON: ${privateText}`, privateText], changedFiles: ['sample-app/store.ts', privateText],
  initialization: { requestedContext: 32768, promptBytes: privateText } };
const verdict = { ...hidden, outcome: 'REJECTED', results: [result], sonarGate: 'pending', mergeEligible: false,
  regressions: { tests: 130, typecheck: true, passed: false, ...hidden } };

test('status, incidents and verdicts print only safe summaries of untrusted receipts', ({ onTestFinished }) => {
  const runId = randomUUID();
  const dir = runPath(runId, true);
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const review = { ...hidden, number: 1, incidentId, verdict, confirmedBaseline: ['SC-008', privateText] };
  save(join(dir, 'summary.json'), { ...hidden, runId, outcome: 'RUNNING', pending: privateText,
    completedScenarios: [result], incidentIds: [incidentId, privateText], attempts: [attempt], verification: [verdict] });
  save(join(dir, 'progress.json'), { ...hidden, activities: [{ step: 'echo-SC-008', status: 'failed', at: privateText }] });
  save(join(dir, 'incidents.json'), [{ ...hidden, id: incidentId, severity: 'critical', evidence: [result],
    scenarioIds: ['SC-008', privateText], violatedInvariants: ['requestConflict', privateText] }]);
  save(join(dir, 'verdicts.json'), [review]);
  function cli(command: string) {
    const text = execFileSync(process.execPath, ['phase3/cli.ts', command, runId], { encoding: 'utf8', timeout: 10000 });
    expect(text).not.toContain(privateText);
    expect(text).not.toMatch(/"(?:token|database|guard|proposalJson|replies|rows|explanation|reasons)":/);
    return JSON.parse(text);
  }
  const status = cli('status');
  expect(status).toMatchObject({ runId, outcome: 'REQUIRES_HUMAN_REVIEW', pending: 'Review failed activity: echo-SC-008',
    incidentIds: [incidentId], completedScenarios: [{ scenarioId: 'SC-008', violatedInvariants: ['requestConflict'] }],
    attempts: [{ status: 'proposed', diagnostic: ['MARKDOWN_WRAPPED_JSON', 'OTHER'], changedFiles: ['sample-app/store.ts'] }] });
  expect(cli('incidents')).toEqual([{ id: incidentId, severity: 'critical', scenarioIds: ['SC-008'],
    violatedInvariants: ['requestConflict'], results: [{ scenarioId: 'SC-008', outcome: 'violation', expectedBookings: 1,
      bookings: 2, available: 8, violatedInvariants: ['requestConflict'] }] }]);
  expect(cli('verdicts')[0]).toMatchObject({ incidentId, number: 1, confirmedBaseline: ['SC-008'],
    verdict: { outcome: 'REJECTED', regressions: { tests: 130, passed: false, typecheck: true },
      results: [{ scenarioId: 'SC-008', bookings: 2 }], sonarGate: 'pending', mergeEligible: false } });
});

test('live and trial reports reject free text even inside allowed keys and never assert a remote pass', () => {
  const bad = { outcome: privateText, status: privateText, number: hidden, incidentId: privateText,
    modelSteps: -1, durationMs: privateText, results: [{ scenarioId: privateText, bookings: hidden }],
    regressions: { typecheck: privateText, tests: privateText }, sonarGate: 'passed', mergeEligible: true };
  expect(statusReport({ runId: privateText })).toBeNull();
  const reports = [attemptReport(bad), verdictReport(bad), statusReport({ ...bad, runId: randomUUID(),
    pending: privateText, attempts: [bad], verification: [bad] }, { activities: [{ step: privateText, at: privateText }] })];
  expect(JSON.stringify(reports)).not.toMatch(/private-fixture-value|"sonarGate"|"mergeEligible"/);
});
