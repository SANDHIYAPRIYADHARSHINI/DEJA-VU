import { inspectTirionResult } from '../src/integrations/tirion-result.ts';
import { digest, model } from './files.ts';
import { failureDetails } from './initialization.ts';
import { parseProposal } from './proposal.ts';

type Child = { status: number | null; stdout: string | null; stderr: string | null; error?: Error };
type Response = { modelSteps: number; diagnostic: string[]; responseDigest?: string; rawResponseDigest?: string } & (
  { status: 'invalid' | 'unavailable' } | { status: 'validated'; proposalJson: string; guard: string }
);

const unexpected = 'UNEXPECTED_RESPONSE_FIELD: Expected a text answer in final_text for the Ollama agent route.';
const schemaFailure = 'SCHEMA_VALIDATION: Tirion reported a structured output validation failure.';

// A JSON fence is transport only. Never search prose for a JSON substring,
// combine blocks, repair syntax or pass an unvalidated answer into feedback.
function answer(text: string, previous: readonly string[]): Response {
  const diagnostic: string[] = [];
  const raw = text.trim();
  const fence = /^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/i.exec(raw);
  const wrapped = fence && !fence[1]!.includes('```');
  const proposalJson = wrapped ? fence[1]!.trim() : raw;
  if (wrapped) diagnostic.push('MARKDOWN_WRAPPED_JSON: Removed one outer fence before strict validation.');
  const evidence = { modelSteps: 1, responseDigest: digest(proposalJson),
    ...(wrapped && { rawResponseDigest: digest(raw) }) };
  if (!proposalJson) return { ...evidence, status: 'invalid',
    diagnostic: [...diagnostic, 'EMPTY_RESPONSE: Return a nonempty JSON object.'] };
  const proposal = parseProposal(proposalJson, previous);
  if (proposal.problem !== undefined) {
    const reason = proposal.category ? `${proposal.category}: ${proposal.problem}` : proposal.problem;
    return { ...evidence, status: 'invalid', diagnostic: [...diagnostic, reason] };
  }
  return { ...evidence, status: 'validated', diagnostic, proposalJson, guard: proposal.guard };
}

// Tirion 0.5.0.983 headless: structured_output belongs to --output-schema,
// not an Ollama agent turn. Never guess alternate fields or trust a failed turn.
export function repairResponse(child: Child, previous: readonly string[] = []): Response {
  const stdout = child.stdout ?? '';
  const stderr = child.stderr ?? '';
  const { outcome } = inspectTirionResult(child.status, stdout, stderr);
  if (child.error || child.status !== 0 || outcome !== 'completed') {
    const failure = failureDetails(stdout, stderr, child.error);
    if (outcome === 'invalid-result') {
      if (!stdout.trim()) failure.diagnostic.unshift('EMPTY_RESPONSE: Missing Tirion result.');
      else {
        try {
          JSON.parse(stdout);
          failure.diagnostic.unshift('UNEXPECTED_RESPONSE_FIELD: Missing or invalid outcome.status.');
        } catch { failure.diagnostic.unshift('MALFORMED_JSON: Invalid Tirion result envelope.'); }
      }
    }
    return { status: 'unavailable', modelSteps: failure.modelSteps, diagnostic: [outcome, ...failure.diagnostic] };
  }
  const reply = JSON.parse(stdout);
  if (reply.model_steps !== 1 || reply.provider !== 'ollama' ||
      (reply.effective_model ?? reply.configured_model) !== model.slice('ollama:'.length) || reply.exit_code !== 0) {
    return { status: 'unavailable', modelSteps: 0, diagnostic: ['unverified model execution'] };
  }
  if (reply.structured_output_error != null || reply.exit_classification === 'structured_output_invalid') {
    return { status: 'invalid', modelSteps: 1, diagnostic: [schemaFailure] };
  }
  if (reply.structured_output != null || typeof reply.final_text !== 'string') {
    return { status: 'invalid', modelSteps: 1, diagnostic: [unexpected] };
  }
  return answer(reply.final_text, previous);
}
