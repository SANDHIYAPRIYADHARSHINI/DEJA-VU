import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tirionLaunch } from '../src/integrations/tirion-launch.ts';
import { baseline, directory, model, read, regular, sample, save, verified } from './files.ts';
import { copySample, inspectCopy, materialize, reviewedInsertion } from './proposal.ts';
import type { Round } from './corrections.ts';
import { repairResponse } from './repair-response.ts';
import { repairPrompt, type RepairInput } from './repair-input.ts';

export type Attempt = {
  status: 'proposed' | 'unavailable' | 'invalid' | 'unsafe' | 'uncertain';
  baselineRevision: string; candidateRevision?: string; changedFiles: string[]; patchDigest?: string;
  modelSteps: number; durationMs: number; diagnostic: string[]; exitCode: number | null;
  responseDigest?: string; rawResponseDigest?: string; proposalJson?: string; guard?: string;
  initialization?: { requestedContext: number; promptBytes: number; evidenceBytes: number };
};

export type ExecutionMode = 'host' | 'advisory';

// Legacy journals never authorized a repair. The CLI and the actual launcher
// both enforce the same host boundary as the isolated trial.
export function executionMode(mode: unknown, env: NodeJS.ProcessEnv = process.env): ExecutionMode {
  if (mode === undefined || mode === 'advisory') return 'advisory';
  if (mode !== 'host') throw new Error('Unknown workflow mode');
  if (env.TIRION_SANDBOX || env.TIRION_SANDBOX_FACTS || env.TIRION_SANDBOX_NETWORK) throw new Error('Host PowerShell only');
  return 'host';
}

// Explicit native allocation, not a claim about the model's maximum or
// whatever context a previous Omega call happened to leave loaded.
export const requestedContext = 32_768;

export function temporaryProfile() {
  return `[provider_profiles.ollama]
authentication = { primary = { source = "none" } }
base_url = "http://localhost:11434/api"
ollama_api = "native"
num_ctx = ${requestedContext}
[model_profiles.local]
provider_profile = "ollama"
base_model = "${model.slice('ollama:'.length)}"
[roles]
build = "local"
`;
}

export function prepareSession(sandbox: string) {
  const settings = join(sandbox, 'home', 'config');
  mkdirSync(settings, { recursive: true });
  writeFileSync(join(settings, 'user-settings.toml'), temporaryProfile(), { flag: 'wx', mode: 0o600 });
  return tirionLaunch(sandbox);
}

function invoke(dir: string, input: string) {
  executionMode('host');
  const sandbox = mkdtempSync(join(dir, 'session-'));
  try {
    const { executable, env } = prepareSession(sandbox);
    // Ollama agent turns reject --output-schema, and --output-schema-retries
    // is illegal on its own. Only the external controller can request another answer.
    return spawnSync(executable, [
      '--in-process', '--prompt', '-', '--mode', 'ask', '--format', 'result-json', '--quiet',
      '--build-provider-profile', 'ollama', '--build-base-model', model.slice('ollama:'.length),
      '--no-subagents', '--no-memory-auto-save', '--max-model-requests', '1',
      '--prompt-permission-mode', 'fail-on-ask', '--deny-tool', '*', '--ephemeral', '--timeout', '240',
    ], { cwd: join(dir, 'work'), shell: false, windowsHide: true, timeout: 255_000, killSignal: 'SIGKILL',
      input, stdio: 'pipe', maxBuffer: 1024 * 1024, encoding: 'utf8', env });
  } finally {
    rmSync(sandbox, { recursive: true, force: true, maxRetries: 3 });
  }
}

export function audit(dir: string, attempt: Attempt) {
  if (attempt.status !== 'proposed' || !attempt.guard || attempt.baselineRevision !== verified ||
      attempt.modelSteps < 1 || attempt.exitCode !== 0 || attempt.changedFiles.join() !== 'sample-app/store.ts') {
    throw new Error('Missing proposal');
  }
  const { patch, source } = reviewedInsertion(attempt);
  if (read(join(dir, 'proposal.patch')) !== patch ||
      inspectCopy(join(dir, 'work'), source) !== attempt.candidateRevision) throw new Error('Proposal mismatch');
}

function emptyAttempt(): Attempt {
  return { status: 'uncertain', baselineRevision: verified, changedFiles: [],
    modelSteps: 0, durationMs: 0, diagnostic: [], exitCode: null };
}

// An existing reservation is never permission to relaunch, even without a receipt.
export function reconcile(dir: string): Attempt | undefined {
  if (!directoryExists(dir)) return undefined;
  const receipt = join(dir, 'attempt.json');
  if (!regular(receipt, true)) return { ...emptyAttempt(), diagnostic: ['interrupted; inspect workspace'] };
  const saved: Attempt = JSON.parse(read(receipt));
  if (saved.baselineRevision !== verified) throw new Error('Changed repair baseline');
  if (saved.status === 'proposed') audit(dir, saved);
  return saved;
}

export function mend(dir: string, evidence: RepairInput, previous: string[] = [], round: Round = { number: 1, feedback: [] }): Attempt {
  baseline();
  const saved = reconcile(dir);
  if (saved) return saved;
  executionMode('host');
  const started = performance.now();
  const result = emptyAttempt();
  const receipt = join(dir, 'attempt.json');
  mkdirSync(dir);
  const work = join(dir, 'work');
  copySample(work);
  function finish(status: Attempt['status'], diagnostic: string[]) {
    Object.assign(result, { status, diagnostic, durationMs: Math.round(performance.now() - started) });
    save(receipt, result);
    return result;
  }
  let child;
  const { text: input, promptBytes, evidenceBytes } = repairPrompt(evidence, round);
  result.initialization = { requestedContext, promptBytes, evidenceBytes };
  try { child = invoke(dir, input); }
  catch { return finish('unavailable', ['launch or session failure']); }
  result.exitCode = child.status;
  try { inspectCopy(work, read(join(sample, 'store.ts'))); }
  catch { return finish('unsafe', ['unexpected workspace modification']); }
  const response = repairResponse(child, previous);
  result.modelSteps = response.modelSteps;
  if (response.responseDigest) result.responseDigest = response.responseDigest;
  if (response.rawResponseDigest) result.rawResponseDigest = response.rawResponseDigest;
  if (response.status !== 'validated') return finish(response.status, response.diagnostic);
  const { guard, proposalJson } = response;
  Object.assign(result, { guard, proposalJson }, materialize(dir, guard));
  return finish('proposed', response.diagnostic);
}

function directoryExists(path: string) {
  try { return !!directory(path); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}
