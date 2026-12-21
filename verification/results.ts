import { readFileSync } from 'node:fs';
import { databasePath, evidencePath, requireScenario } from './storage.ts';
import { inspect } from './state.ts';

const [, , runId, selection] = process.argv;
if (!runId) throw new Error('Expected a booking run UUID and optional scenario ID');
const filter = selection === undefined ? undefined : requireScenario(selection);
const lines = readFileSync(evidencePath(runId), 'utf8').trim().split('\n');
let found = false;
for (const line of lines) {
  const event = JSON.parse(line);
  if (event.runId !== runId) throw new Error('Invalid scenario record');
  const id = requireScenario(event.scenarioId);
  if (filter && filter !== id) continue;
  found = true;
  const current = event.observed ? inspect(databasePath(runId, id)) : null;
  const matchesDatabase = current && JSON.stringify(current) === JSON.stringify(event.observed);
  console.log(JSON.stringify({ ...event, matchesDatabase, ...(!matchesDatabase && { current }) }, null, 2));
  if (matchesDatabase === false) process.exitCode = 1;
}
if (!found) throw new Error('Scenario not present in this run');
