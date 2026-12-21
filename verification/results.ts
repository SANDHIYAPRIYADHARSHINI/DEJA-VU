import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { scenarios } from './contract.ts';
import { inspect } from './state.ts';

const [, , runId, filter] = process.argv;
if (!runId || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(runId)) {
  throw new Error('Expected a booking run UUID and optional scenario ID');
}
const dir = join('runs', 'booking', runId);
const lines = readFileSync(join(dir, 'events.jsonl'), 'utf8').trim().split('\n');
let found = false;
for (const line of lines) {
  const event = JSON.parse(line);
  if (event.runId !== runId || !scenarios.includes(event.scenarioId)) throw new Error('Invalid scenario record');
  if (filter && filter !== event.scenarioId) continue;
  found = true;
  const current = event.observed ? inspect(join(dir, `${event.scenarioId}.sqlite`)) : null;
  const matchesDatabase = current && JSON.stringify(current) === JSON.stringify(event.observed);
  console.log(JSON.stringify({ ...event, matchesDatabase, ...(!matchesDatabase && { current }) }, null, 2));
  if (matchesDatabase === false) process.exitCode = 1;
}
if (!found) throw new Error('Scenario not present in this run');
