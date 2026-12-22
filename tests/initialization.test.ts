import { expect, test } from 'vitest';
import { failureDetails } from '../phase3/initialization.ts';
import { requestedContext, temporaryProfile } from '../phase3/mender.ts';

test('temporary repair profile pins the native loopback context without credentials', () => {
  const profile = temporaryProfile();
  expect(profile).toContain('[provider_profiles.ollama]');
  expect(profile).toContain('base_url = "http://localhost:11434/api"');
  expect(profile).toContain('ollama_api = "native"');
  expect(profile).toContain('source = "none"');
  expect(profile).toContain(`num_ctx = ${requestedContext}`);
  expect(profile).toContain('base_model = "gemma4:e4b-it-q4_K_M"');
  expect(profile).not.toContain('api_key');
});

test('classifies memory exhaustion separately from a prompt that does not fit', () => {
  const message = 'Failed to initialize: Ollama has no memory to load. Model requires more system memory (8.9 GiB) than is available (6.1 GiB). Context window: 65,536';
  const result = failureDetails(JSON.stringify({ error: message, model_steps: 0 }), '');
  expect(result.modelSteps).toBe(0);
  expect(result.diagnostic).toContain('Tirion initialization failed');
  expect(result.diagnostic).toContain('Memory required: 8.9 GiB');
  expect(result.diagnostic).toContain('Memory available: 6.1 GiB');
  expect(result.diagnostic).toContain('Context window: 65536');
  expect(result.diagnostic.join()).toContain('reduce num_ctx');
  expect(result.diagnostic.join()).not.toContain('larger num_ctx');
});

test('extracts request capacity and step count from a structured failure without recording secrets', () => {
  const reason = 'The window Ollama loaded this model with is 4,096 tokens. This request needs at least 12,300 tokens. Provider profile: private-route';
  const output = JSON.stringify({ model_steps: 1, outcome: { reason }, final_text: 'secret model output out of memory' });
  const failure = failureDetails(output, 'HTTP 400 C:\\private\\config token=secret');
  expect(failure.modelSteps).toBe(1);
  expect(failure.diagnostic).toContain('Tokens reported: 4096');
  expect(failure.diagnostic).toContain('Tokens required: 12300');
  expect(failure.diagnostic).toContain('HTTP 400');
  expect(failure.diagnostic.join()).toContain('larger num_ctx');
  expect(failure.diagnostic.join()).not.toMatch(/secret|private|reduce num_ctx/);
});

test('partial, missing and unknown provider errors do not leak the raw child streams', () => {
  const details = failureDetails('incomplete JSON with sensitive details', 'tool-output root claim failed: os error 6');
  expect(details.diagnostic).toContain('Windows invalid handle (OS error 6)');
  expect(details.diagnostic.join()).not.toContain('sensitive');
  expect(failureDetails('', 'opaque sensitive details').diagnostic).toEqual(['Unclassified Tirion failure; raw output withheld']);
  const error = Object.assign(new Error('secret'), { code: 'ETIMEDOUT' });
  expect(failureDetails('', '', error).diagnostic).toEqual(['Parent timeout']);
});
