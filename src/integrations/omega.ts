import { createProviderFromModel } from '@future-agi/omega-core';
import { runAgent } from '@future-agi/omega-sdk';

const keys = new Map([
  ['openai', 'OPENAI_API_KEY'], ['anthropic', 'ANTHROPIC_API_KEY'],
  ['google', 'GEMINI_API_KEY'], ['groq', 'GROQ_API_KEY'],
  ['openrouter', 'OPENROUTER_API_KEY'], ['xai', 'XAI_API_KEY'],
  ['deepseek', 'DEEPSEEK_API_KEY'], ['mistral', 'MISTRAL_API_KEY'],
]);

export class ConfigurationError extends Error {}

export function liveProvider(env: NodeJS.ProcessEnv, totalTimeoutMs = 60_000) {
  const model = env.DEJAVU_MODEL?.trim() ?? '';
  const vendor = model.split(':')[0] ?? '';
  const key = keys.get(vendor);
  if ((!key && vendor !== 'ollama') || !/^[a-z]+:[\w./:-]+$/.test(model)) {
    throw new ConfigurationError('Set DEJAVU_MODEL to a supported vendor:model (see README).');
  }
  if (key && !env[key]?.trim()) throw new ConfigurationError(`${vendor} requires ${key}.`);
  return createProviderFromModel(model, {
    env: key ? { [key]: env[key] } : {},
    retry: false, providerDefaults: false, totalTimeoutMs,
  });
}

export type Provider = ReturnType<typeof liveProvider>;

export async function ask(provider: Provider, name: 'scout' | 'echo' | 'mender' | 'skeptic', instructions: string, input: unknown) {
  try {
    const reply = await runAgent({ name, model: provider.id, instructions, tools: [] },
      JSON.stringify(input), { providers: [provider] });
    if (typeof reply.content === 'string' && reply.content.trim() && !reply.truncated &&
        !reply.outputTruncation && !reply.stopReason) return reply.content.trim();
  } catch {
    // Omega journals thrown messages. Never propagate a provider body into that store.
  }
  throw new Error('Agent did not return a complete text response.');
}
