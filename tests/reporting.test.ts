import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { logEvent } from '../src/reporting/jsonl.ts';

test('appends one timestamped JSON object per event without raw payloads', ({ onTestFinished }) => {
  const dir = mkdtempSync('runs/log-');
  onTestFinished(() => rmSync(dir, { recursive: true }));
  const file = join(dir, 'run.jsonl');
  logEvent(file, 'a', 'scout', 'started');
  logEvent(file, 'a', 'scout', 'completed');
  const records = readFileSync(file, 'utf8').trimEnd().split('\n').map(line => JSON.parse(line));
  expect(records.map(record => record.event)).toEqual(['started', 'completed']);
  for (const record of records) {
    expect(record).toEqual({ timestamp: new Date(record.timestamp).toISOString(), runId: 'a',
      step: 'scout', event: expect.any(String), pid: process.pid });
  }
});
