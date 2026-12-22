import { randomInt } from 'node:crypto';
import { scenarios } from './contract.ts';
import { newRun, runScenario } from './run.ts';

const [, , selection, rawSeed, encoded] = process.argv;
const parameters = encoded === undefined ? undefined : JSON.parse(Buffer.from(encoded, 'base64url').toString());
if (encoded !== undefined && (!parameters || selection === 'all' || encoded.length > 1024)) throw new Error('Invalid parameters');
const selected = scenarios.filter(id => selection === 'all' || selection === id);
const seed = rawSeed === undefined ? randomInt(0x80000000) : Number(rawSeed);
if (!selected.length || !Number.isSafeInteger(seed) || seed < 0 || seed >= 0x80000000 || rawSeed === '') {
  throw new Error('Expected a scenario ID or all, and an optional integer seed (0–2147483647).');
}
const run = newRun();
const results = [];
for (const id of selected) {
  const result = await runScenario(run, id, seed, parameters);
  results.push(result);
  const { scenarioId, outcome, durationMs, violatedInvariants, error } = result;
  console.log(JSON.stringify({ scenarioId, outcome, durationMs, violatedInvariants, error }));
}
const harnessPassed = results.every(result => result.outcome !== 'harness_error');
const violations = results.filter(result => result.outcome === 'violation').length;
console.log(JSON.stringify({ ...run, seed, harnessPassed, violations }));
process.exitCode = harnessPassed ? (violations ? 2 : 0) : 1;
