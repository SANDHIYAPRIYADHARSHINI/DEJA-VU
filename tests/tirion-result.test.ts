import { expect, test } from 'vitest';
import { inspectTirionResult } from '../src/integrations/tirion-result.ts';

const answer = { outcome: { status: 'completed' }, final_text: 'Headless prompts: tirion --prompt' };

test('requires success from the process, terminal status and the actual help answer', () => {
  expect(inspectTirionResult(0, JSON.stringify(answer), '').passed).toBe(true);
  expect(inspectTirionResult(1, JSON.stringify(answer), '').passed).toBe(false);
  expect(inspectTirionResult(0, JSON.stringify({ ...answer, outcome: { status: 'failed' } }), '').passed).toBe(false);
  expect(inspectTirionResult(0, JSON.stringify({ outcome: answer.outcome, error: answer.final_text }), '').passed).toBe(false);
  expect(inspectTirionResult(null, '', '').passed).toBe(false);
  expect(inspectTirionResult(0, 'not JSON', '').passed).toBe(false);
});

test('limits failed diagnostics to known categories without echoing the child environment', () => {
  const result = inspectTirionResult(1, JSON.stringify({ outcome: { status: 'failed' },
    error: 'private path: tool-output root claim failed: The handle is invalid. (os error 6)' }), 'private stderr');
  expect(result).toEqual({ passed: false, exitCode: 1, outcome: 'failed', hasAnswer: false,
    diagnostic: ['tool-output root claim failed', 'os error 6'] });
});
