import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { inspectTirionResult } from './tirion-result.ts';
import { tirionLaunch } from './tirion-launch.ts';

// Exact help topics resolve locally. This probes --prompt, not a paid model or a repair.
const dir = mkdtempSync(resolve('runs', 'tirion-'));
try {
  const cwd = join(dir, 'example');
  mkdirSync(cwd);
  mkdirSync(join(dir, 'home'));
  const { executable, env } = tirionLaunch(dir);
  const result = spawnSync(executable, [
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
} catch {
  // Filesystem errors can include private profile paths. Never fall back to a PATH search.
  console.error(JSON.stringify({ passed: false, diagnostic: ['Check the standard Tirion installation and probe directory.'] }));
  process.exitCode = 1;
} finally {
  rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
}
