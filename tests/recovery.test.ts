import { execFileSync, fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test } from 'vitest';

function cli(cwd: string, ...args: string[]) {
  const output = execFileSync(process.execPath, [resolve('src/cli.ts'), ...args], {
    cwd, timeout: 40_000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  });
  return JSON.parse(output);
}

test.for(['completed', 'inflight'])('kill worker with Scout %s and recover in a fresh process',
  { timeout: 180_000 }, async (boundary, { onTestFinished }) => {
    const cwd = mkdtempSync('runs/recovery-');
    const worker = fork(resolve('tests/fixtures/worker.ts'), [boundary], { cwd, execArgv: [], timeout: 50_000 });
    const exited = once(worker, 'exit');
    onTestFinished(async () => {
      if (worker.exitCode === null && worker.signalCode === null) worker.kill('SIGKILL');
      await exited;
      rmSync(cwd, { recursive: true, force: true });
    });
    const first = await Promise.race([once(worker, 'message'), exited]);
    expect(first[0]).toBe('committed');
    expect(worker.kill('SIGKILL')).toBe(true);
    await exited;
    expect(() => cli(cwd, 'daily')).toThrow('unfinished scheduled run');
    if (boundary === 'inflight') {
      expect(() => cli(cwd, 'recover', 'daily-isolated')).toThrow('Run requires review');
      return;
    }
    const recovered = cli(cwd, 'recover', 'daily-isolated');
    expect(recovered).toMatchObject({ status: 'succeeded', counts: { succeeded: 2, replayed: 1 } });
    expect(cli(cwd, 'recover', 'daily-isolated').counts.replayed).toBe(2);

    const events = readFileSync(join(cwd, 'runs/events.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
    const starts = events.filter(record => record.event === 'started' && record.step !== 'workflow');
    expect(starts.map(record => record.step)).toEqual(['scout', 'echo']);
    expect(starts[0].pid).toBe(worker.pid);
    expect(starts[1].pid).not.toBe(worker.pid);
  });

test('Omega schedules a first daily run and defers a second tick across processes',
  { timeout: 90_000 }, ({ onTestFinished }) => {
    const cwd = mkdtempSync('runs/schedule-');
    onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));
    expect(cli(cwd, 'daily').status).toBe('succeeded');
    expect(cli(cwd, 'daily').status).toBe('not_due');
  });
