import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

function npm(...args) {
  const result = spawnSync(process.execPath, [process.env.npm_execpath, ...args], {
    cwd: import.meta.dirname,
    stdio: 'inherit',
    shell: false,
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

if (['vite', 'zod'].some((pkg) => !existsSync(new URL(`node_modules/${pkg}/package.json`, import.meta.url))))
  npm('ci');
const task = process.argv[2] ?? 'start';
if (!['start', 'demo:build', 'demo:preview'].includes(task)) throw new Error('Invalid dashboard command');
npm('run', task);
