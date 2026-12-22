// Treat provider output as untrusted. Only fixed messages and tightly scoped
// measurements may enter receipts or the Skeptic handover, never raw CLI text.
const causes: [RegExp, string][] = [
  [/--output-schema is not supported|provider refused the schema|structured output is unavailable|does not support (?:structured output|json schema)/i,
    'UNSUPPORTED_PROVIDER_CAPABILITY: Provider cannot honor structured output on this route'],
  [/structured_output_invalid|reply did not match --output-schema/i, 'SCHEMA_VALIDATION: Tirion rejected the structured answer'],
  [/failed to initialize|initialization failed/i, 'Tirion initialization failed'],
  [/ollama has no memory to load|requires more system memory|out of memory|not enough (?:system )?memory|failed to allocate|insufficient memory/i,
    'Ollama could not allocate model memory; free RAM or reduce num_ctx'],
  [/window ollama loaded this model with|context (?:window|length).{0,60}(?:too small|exceeded|not enough)|does not fit|exceeds? (?:the )?(?:maximum )?context/i,
    'Input exceeds the usable context window; a larger num_ctx may be needed'],
  [/cut the prompt to fit|truncat(?:ed|ing) (?:the )?(?:input|prompt)/i, 'Ollama truncated the input'],
  [/ollama isn.t running|connection refused|failed to connect|unreachable/i, 'Local Ollama connection unavailable'],
  [/model .{0,80}(?:not found|not installed)|doesn.t list the model/i, 'Local model not found'],
  [/unknown provider|provider profile .{0,80}(?:missing|not found|not configured)|configuration error/i, 'Invalid or missing provider configuration'],
  [/context window|num_ctx/i, 'Ollama context setting referenced'],
  [/provider profile/i, 'Provider profile referenced'],
  [/not configured|missing credentials|api key required|sign in/i, 'Authentication or profile configuration required'],
  [/failed to (open|read|create|load)/i, 'Resource could not be opened or loaded'],
  [/connection failed|not running|offline/i, 'Service offline or connection failed'],
  [/tool-output root claim failed/i, 'tool-output root claim failed'],
  [/os error 6\b|handle is invalid/i, 'Windows invalid handle (OS error 6)'],
  [/access is denied|permission denied|fail_on_ask/i, 'Permission denied'],
  [/timed? out|timeout/i, 'Timeout'],
  [/step_limit/i, 'Model step limit reached'],
  [/unsupported|not supported/i, 'Unsupported configuration or feature'],
];

function measurements(text: string) {
  const facts = new Set<string>();
  for (const match of text.matchAll(/\b(\d{1,4}(?:\.\d{1,3})?)\s*(GiB|MiB|GB|MB)\b/gi)) {
    const before = text.slice(Math.max(0, match.index - 100), match.index);
    const after = text.slice(match.index + match[0].length, match.index + match[0].length + 20);
    const available = /available|free/i.test(before) || /^\)?\s*(available|free)/i.test(after);
    const label = available ? 'available' : /requir|need/i.test(before) ? 'required' : 'reported';
    facts.add(`Memory ${label}: ${Number(match[1])} ${match[2]}`);
    if (facts.size === 4) break;
  }
  for (const match of text.matchAll(/\b(\d{1,3}(?:,\d{3}){1,2}|\d{1,8})[- ]tokens?\b/gi)) {
    const before = text.slice(Math.max(0, match.index - 40), match.index);
    const label = /requires?|needs?|at least/i.test(before) ? 'required' : 'reported';
    facts.add(`Tokens ${label}: ${Number(match[1]!.replaceAll(',', ''))}`);
    if (facts.size >= 8) break;
  }
  const context = /\b(?:num_ctx|context window)\s*[:=]\s*(\d{1,3}(?:,\d{3}){1,2}|\d{1,8})\b/i.exec(text);
  if (context) facts.add(`Context window: ${Number(context[1]!.replaceAll(',', ''))}`);
  const http = /\bHTTP(?:\/\d\.\d)?\s+([45]\d{2})\b/i.exec(text);
  if (http) facts.add(`HTTP ${http[1]}`);
  return [...facts];
}

export function failureDetails(stdout: string, stderr: string, error?: Error) {
  let reason = '';
  let modelSteps = 0;
  try {
    const result = JSON.parse(stdout);
    if (result?.model_steps === 1) modelSteps = 1;
    reason = JSON.stringify([result?.error, result?.outcome, result?.exit_classification, result?.incomplete?.reason,
      result?.structured_output_error != null ? 'structured_output_invalid' : null]);
  } catch { /* A partial stream is not authoritative; classify only known signatures. */
    reason = stdout;
  }
  const text = `${reason}\n${stderr}`.replace(/\\[rnt]/g, ' ');
  const diagnostic = causes.filter(([pattern]) => pattern.test(text)).map(([, message]) => message);
  if (error) diagnostic.unshift((error as NodeJS.ErrnoException).code === 'ETIMEDOUT' ? 'Parent timeout' : 'Launcher failure');
  if (!diagnostic.length) diagnostic.push('Unclassified Tirion failure; raw output withheld');
  return { modelSteps, diagnostic: [...diagnostic, ...measurements(text)] };
}
