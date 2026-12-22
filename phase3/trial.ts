import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { newRun, runScenario } from '../verification/run.ts';
import { baseline, runPath, save } from './files.ts';
import { executionMode, mend } from './mender.ts';
import { correctiveRounds } from './corrections.ts';
import { verifyAttempt } from './skeptic.ts';

executionMode('host');
baseline();
const runId = randomUUID();
const dir = runPath(runId, true);
const event = await runScenario(newRun(), 'SC-003', 42);
if (event.outcome !== 'violation') throw new Error('No reproducible SC-003 violation');
const incident = { reproduce: 'npm.cmd run scenario -- SC-003 42', event };
save(join(dir, 'incident.json'), incident);
console.log(JSON.stringify({ runId, bookingRun: event.runId }));
const attempt = correctiveRounds(round => {
  const folder = round.number === 1 ? 'trial' : `trial-${round.number}`;
  const result = mend(join(dir, folder), incident, [], round);
  const { status, exitCode, modelSteps, diagnostic, durationMs, responseDigest } = result;
  console.log(JSON.stringify({ number: round.number, folder, status, exitCode, modelSteps, diagnostic, durationMs, responseDigest }));
  return { ...result, folder, number: round.number };
});
const verdict = verifyAttempt(join(dir, attempt.folder), attempt);
save(join(dir, 'verdict.json'), verdict);
console.log(JSON.stringify({ runId, bookingRun: event.runId, attempt, outcome: verdict.outcome, reasons: verdict.reasons }));
if (verdict.outcome !== 'ACCEPTED_LOCALLY') process.exitCode = 1;
