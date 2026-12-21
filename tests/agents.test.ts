import { expect, test } from 'vitest';
import { contract, echo, scout } from '../src/agents/probe.ts';
import { liveProvider } from '../src/integrations/omega.ts';

test('offline workers pass the contract and check actual SQLite insert counts', async () => {
  const summary = await scout();
  expect(summary).toContain(contract.requirements[0]);
  const result = await echo({ runId: 'probe', from: 'scout', to: 'echo', contract, summary });
  expect(result).toBe('local-duplicate-v1: two attempts, 1 row.');
});

test('live mode never silently chooses credentials or a fake model', () => {
  expect(() => liveProvider({})).toThrow('DEJAVU_MODEL');
  expect(() => liveProvider({ DEJAVU_MODEL: 'openai:gpt-4o-mini' })).toThrow('OPENAI_API_KEY');
  expect(() => liveProvider({ DEJAVU_MODEL: 'google:example' })).toThrow('GEMINI_API_KEY');
  expect(() => liveProvider({ DEJAVU_MODEL: 'unknown:value' })).toThrow('DEJAVU_MODEL');
  expect(liveProvider({ DEJAVU_MODEL: 'ollama:qwen3:8b' }).id).toBe('ollama:qwen3:8b');
});

test('Omega preserves the full local Gemma tag and quantization suffix', () => {
  const model = 'ollama:gemma4:e4b-it-q4_K_M';
  expect(liveProvider({ DEJAVU_MODEL: model }).id).toBe(model);
});
