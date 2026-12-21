// Treat CLI output as untrusted: report only known states, never raw output or paths.
export function inspectTirionResult(exitCode: number | null, stdout: string, stderr: string) {
  let outcome = 'invalid-result';
  let hasAnswer = false;
  try {
    const record = JSON.parse(stdout);
    const status = record?.outcome?.status;
    if (['completed', 'incomplete', 'failed', 'cancelled'].includes(status)) outcome = status;
    hasAnswer = typeof record?.final_text === 'string' && /--prompt/.test(record.final_text)
      && /headless/i.test(record.final_text);
  } catch {
    // A launch failure or timeout can leave stdout empty or incomplete.
  }
  const passed = exitCode === 0 && outcome === 'completed' && hasAnswer;
  const matches = `${stderr}\n${stdout}`.match(/tool-output root claim failed|os error \d+|access is denied|not configured|sign in|api key required/gi);
  return { passed, exitCode, outcome, hasAnswer, diagnostic: passed ? [] : [...new Set(matches)] };
}
