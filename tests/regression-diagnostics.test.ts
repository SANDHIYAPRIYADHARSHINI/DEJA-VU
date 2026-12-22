import { expect, test } from 'vitest';
import type { JsonTestResult } from 'vitest/reporters';
import { regressionFailures } from '../phase3/regression-diagnostics.ts';
import { evaluate } from '../phase3/skeptic.ts';

function suite(file: string, title: string, error: string): JsonTestResult {
  return { name: `C:\\private-user\\checkout\\tests\\${file}`, message: '', startTime: 0, endTime: 1,
    status: 'failed', assertionResults: [{ ancestorTitles: [], fullName: title, title, tags: [], meta: {},
      status: 'failed', failureMessages: [error] }] };
}

test('Skeptic retains the known test title and failure class without the absolute stack or payload', () => {
  const name = 'offline campaign: Omega and real Echo continue without model advice; no launch or acceptance is synthesized';
  const failed = suite('campaign-workflow.test.ts', name,
    'Error: Unexpected files\n    at C:\\private-user\\tests\\campaign-workflow.test.ts:35:9\nBearer secret-value');
  expect(regressionFailures({ testResults: [failed] })).toEqual([{ file: 'campaign-workflow.test.ts',
    test: name, reason: 'Unexpected files in checked workspace', line: 35 }]);
});

test('interpolated values, unknown titles and suite messages cannot leak into diagnostics', () => {
  const data = 'private-value';
  const parameterized = suite('recovery.test.ts', `kill worker with Scout ${data} and recover in a fresh process`,
    `AssertionError: expected ${data} to be false`);
  const unknown = suite(`${data}.test.ts`, data, `Error: ${data}`);
  const hook = { ...unknown, assertionResults: [], message: `timed out: ${data}` };
  const failures = regressionFailures({ testResults: [parameterized, unknown, hook] });
  expect(failures[0]).toMatchObject({ test: 'kill worker with Scout %s and recover in a fresh process [case 1]', reason: 'Assertion failed' });
  expect(failures[1]).toMatchObject({ file: 'unknown suite', test: 'test #1' });
  expect(failures[2]?.reason).toBe('Test or hook timed out');
  expect(JSON.stringify(failures)).not.toMatch(/private|Bearer|AssertionError/);
  expect(regressionFailures({ testResults: Array(40).fill(hook) })).toHaveLength(20);
  expect(evaluate([], { tests: 3, typecheck: true, passed: true, durationMs: 0, failures }).outcome).toBe('REJECTED');
});
