import { expect, test } from 'vitest';
import { canResume, matchingGate } from '../src/integrations/sonar.ts';

const passed = { project: { key: 'test-project' }, revision: 'revision-a', status: 'SUCCESS', qualityGate: { status: 'OK' } };
const checks = { attemptId: 'test', requirementsPassed: true, regressionsPassed: true, evidenceRefs: [] };

test('no result, the wrong project or a stale analysis cannot open the gate', () => {
  expect(matchingGate(passed.project.key, passed.revision)).toBe('unknown');
  expect(matchingGate('other', passed.revision, passed)).toBe('unknown');
  expect(matchingGate(passed.project.key, 'revision-b', passed)).toBe('unknown');
  expect(canResume({ ...checks, sonarGate: 'unknown' })).toBe(false);
});

test('a successful background task alone does not establish a passing quality gate', () => {
  const { qualityGate, ...task } = passed;
  expect(matchingGate(task.project.key, task.revision, task)).toBe('unknown');
  expect(matchingGate(task.project.key, task.revision, { ...task, status: 'FAILED', qualityGate })).toBe('unknown');
  expect(matchingGate(task.project.key, task.revision, { ...task, qualityGate: { status: 'ERROR' } })).toBe('failed');
});

test('requirements, regressions and the matching gate must all pass', () => {
  const sonarGate = matchingGate(passed.project.key, passed.revision, passed);
  expect(canResume({ ...checks, sonarGate })).toBe(true);
  expect(canResume({ ...checks, sonarGate, requirementsPassed: false })).toBe(false);
  expect(canResume({ ...checks, sonarGate, regressionsPassed: false })).toBe(false);
  expect(canResume({ ...checks, sonarGate: 'failed' })).toBe(false);
});
