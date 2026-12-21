import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { inspectTirionResult } from './tirion-result.ts';

// Exact help topics resolve locally. This probes --prompt, not a paid model or a repair.
const dir = mkdtempSync(resolve('runs', 'tirion-'));
try {
  const cwd = join(dir, 'example');
  mkdirSync(cwd);
  mkdirSync(join(dir, 'home'));
  const env: NodeJS.ProcessEnv = {
    TIRION_HOME: join(dir, 'home'), TEMP: dir, TMP: dir, TMPDIR: dir,
    TIRION_DISABLE_TELEMETRY: '1', TIRION_DISABLE_TRACE_UPLOADS: '1',
  };
  for (const key of ['PATH', 'SystemRoot', 'PATHEXT', 'ComSpec', 'WINDIR', 'USERPROFILE',
    'TIRION_SANDBOX', 'TIRION_SANDBOX_NETWORK', 'TIRION_SANDBOX_FACTS']) {
    env[key] = process.env[key];
  }
  const result = spawnSync('tirion', [
    '--in-process', '--prompt', '/help headless', '--mode', 'ask', '--format', 'result-json', '--quiet',
    '--no-subagents',
    '--prompt-permission-mode', 'fail-on-ask', '--deny-tool', '*', '--ephemeral', '--timeout', '30',
  ], {
    cwd, shell: false, windowsHide: true, timeout: 45_000, encoding: 'utf8',
    input: '', stdio: 'pipe',
    env,
  });
  const check = inspectTirionResult(result.status, result.stdout ?? '', result.stderr ?? '');
  const error = result.error && 'code' in result.error ? result.error.code : undefined;
  console.log(JSON.stringify({ ...check, error }));
  if (!check.passed) process.exitCode = 1;
} finally {
  rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
}
