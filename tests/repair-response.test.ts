import { expect, test } from 'vitest';
import { correctiveRounds, instructions } from '../phase3/corrections.ts';
import { digest, model } from '../phase3/files.ts';
import { insertion, reviewedInsertion, validateGuard } from '../phase3/proposal.ts';
import { repairResponse } from '../phase3/repair-response.ts';
import { proposalSchema } from '../phase3/structured.ts';

// Handwritten transport fixtures only. This deliberately overbroad rule is not a repair.
const proposal = { rules: [{ where: [{ column: 'eventId', op: 'eq', bind: 'eventId' }], action: 'conflict' }],
  otherwise: 'continue' };
const json = JSON.stringify(proposal);
const completed = { outcome: { status: 'completed' }, provider: 'ollama', configured_model: model.slice('ollama:'.length),
  model_steps: 1, exit_code: 0, structured_output: null, structured_output_error: null };
function envelope(fields: Record<string, unknown>, status = 0) {
  return { status, stdout: JSON.stringify({ ...completed, ...fields }), stderr: 'private stderr' };
}

function expectRejected(child: Parameters<typeof repairResponse>[0], code: string, status = 'invalid') {
  const response = repairResponse(child);
  expect(response.status).toBe(status);
  expect(response.diagnostic.join()).toContain(code);
  expect(response).not.toHaveProperty('guard');
  expect(response).not.toHaveProperty('proposalJson');
  expect(JSON.stringify(response)).not.toMatch(/private|credential|secret|sensitive/i);
}

test('the model sees a closed JSON schema with the local bounds, never a provider retry instruction', () => {
  const prompt = instructions({ number: 1, feedback: [] });
  expect(prompt).toContain(`JSON Schema: ${JSON.stringify(proposalSchema)}`);
  const schema = JSON.parse(JSON.stringify(proposalSchema));
  const rules = schema.properties.rules;
  const where = rules.items.properties.where;
  expect(rules).toMatchObject({ type: 'array', minItems: 1, maxItems: 4 });
  expect(where).toMatchObject({ type: 'array', minItems: 1, maxItems: 3 });
  for (const node of [schema, rules.items, where.items]) {
    expect(node.additionalProperties).toBe(false);
    expect(node.required).toEqual(Object.keys(node.properties));
  }
  expect(where.items.properties.bind.enum).toEqual(['requestId', 'customerId', 'eventId']);
  expect(prompt).not.toContain('--output-schema');
});

test('raw JSON and a single outer JSON fence produce the same independently audited patch', () => {
  for (const text of [json, `\n\`\`\`json\r\n${json}\r\n\`\`\`\n`, `\`\`\`\n${json}\n\`\`\``]) {
    const child = envelope({ final_text: text });
    const response = repairResponse(child);
    if (response.status !== 'validated') throw new Error('Expected a validated transport fixture');
    expect(response.proposalJson).toBe(json);
    expect(response.responseDigest).toBe(digest(json));
    expect(validateGuard(response.guard)).toBe(true);
    if (text === json) expect(response.diagnostic).toEqual([]);
    else {
      expect(response.diagnostic.join()).toContain('MARKDOWN_WRAPPED_JSON');
      expect(response.rawResponseDigest).toBe(digest(text.trim()));
    }
    const { patchDigest } = insertion(response.guard);
    expect(reviewedInsertion({ ...response, patchDigest }).patchDigest).toBe(patchDigest);
    expect(repairResponse(child, [patchDigest]).diagnostic).toContain('duplicate proposal');
  }
});

test('empty, malformed, wrapped and schema-invalid answers stay distinct without leaking model data', () => {
  expectRejected(envelope({ final_text: ' \r\n' }), 'EMPTY_RESPONSE');
  for (const text of ['{"private":', `private\n${json}`, `\`\`\`json\n${json}\n\`\`\`\nprivate`,
    `\`\`\`json\n${json}\n\`\`\`\n\`\`\`json\n${json}\n\`\`\``, `\`\`\`ts\n${json}\n\`\`\``]) {
    expectRejected(envelope({ final_text: text }), 'MALFORMED_JSON');
  }
  const fenced = envelope({ final_text: '```json\n{"private":\n```' });
  expectRejected(fenced, 'MARKDOWN_WRAPPED_JSON');
  expectRejected(fenced, 'MALFORMED_JSON');
  for (const text of ['null', '{"private":"secret"}', json.replace('"op":"eq"', '"op":"private","op":"eq"'),
    json.replace('"bind":"eventId"', '"bind":"private"')]) {
    expectRejected(envelope({ final_text: `\`\`\`json\n${text}\n\`\`\`` }), 'SCHEMA_VALIDATION');
  }
});

test('never substitutes unrelated or conflicting fields for the documented Ollama answer', () => {
  for (const fields of [{ answer: json }, { final_text: proposal }, { structured_output: proposal },
    { final_text: json, structured_output: proposal }, { private: 'secret' }]) {
    expectRejected(envelope(fields), 'UNEXPECTED_RESPONSE_FIELD');
  }
  expectRejected(envelope({ final_text: json, structured_output_error: 'secret' }), 'SCHEMA_VALIDATION');
});

test('bad envelopes, capability refusals and failed turns stop without materialization or raw errors', () => {
  const child = envelope({ final_text: json });
  expectRejected({ ...child, stdout: '' }, 'EMPTY_RESPONSE', 'unavailable');
  expectRejected({ ...child, stdout: '{"private":' }, 'MALFORMED_JSON', 'unavailable');
  expectRejected({ ...child, stdout: '{"private":"secret"}' }, 'UNEXPECTED_RESPONSE_FIELD', 'unavailable');
  for (const error of ['--output-schema is not supported for provider ollama', 'the provider refused the schema',
    'HTTP 501 structured output is unavailable']) {
    expectRejected(envelope({ outcome: { status: 'failed' }, error: `${error}: credential=secret`, final_text: json }, 1),
      'UNSUPPORTED_PROVIDER_CAPABILITY', 'unavailable');
  }
  expectRejected(envelope({ outcome: { status: 'failed' }, exit_classification: 'structured_output_invalid',
    structured_output_error: 'private', final_text: json }, 1), 'SCHEMA_VALIDATION', 'unavailable');
  for (const fields of [{ effective_model: 'wrong' }, { provider: 'other' }, { exit_code: 1 },
    { model_steps: 0 }, { model_steps: 2 }]) {
    expectRejected(envelope({ final_text: json, ...fields }), 'unverified model execution', 'unavailable');
  }
});

test('malformed output uses the external budget; a capability refusal does not start another generation', () => {
  const rounds: number[] = [];
  correctiveRounds(({ number }) => {
    rounds.push(number);
    return repairResponse(envelope({ final_text: 'private' }));
  });
  expect(rounds).toEqual([1, 2, 3]);
  rounds.length = 0;
  correctiveRounds(({ number }) => {
    rounds.push(number);
    return repairResponse(envelope({ outcome: { status: 'failed' }, error: 'provider refused the schema' }, 1));
  });
  expect(rounds).toEqual([1]);
});
