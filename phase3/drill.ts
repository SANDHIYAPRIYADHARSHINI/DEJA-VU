import { fork } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import { read, runPath, save } from './files.ts';
import { createWorkflow, workflow } from './workflow.ts';

const boundary = 'echo-SC-003';
if (process.send && process.argv[2]) {
  await workflow(process.argv[2], false, async step => {
    if (step !== boundary) return;
    process.send?.(step);
    await new Promise(resolve => setTimeout(resolve, 120_000));
  });
} else {
  const runId = createWorkflow();
  const dir = runPath(runId);
  console.log(JSON.stringify({ runId, boundary }));
  const worker = fork(import.meta.filename, [runId], { execArgv: [], timeout: 600_000, killSignal: 'SIGKILL',
    env: { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR, DEJAVU_MODEL: process.env.DEJAVU_MODEL } });
  const exited = once(worker, 'exit');
  const [message] = await Promise.race([once(worker, 'message'), exited]);
  if (message !== boundary || !worker.kill('SIGKILL')) throw new Error('Did not kill at durable SC-003 boundary');
  const [code, signal] = await exited;
  const before = JSON.parse(read(join(dir, 'progress.json'))).activities;
  const result = await workflow(runId, true);
  const rows = read(join(dir, 'events.jsonl')).trim().split('\n').map(line => JSON.parse(line));
  const preserved = before.every(({ step }: { step: string }) => {
    const checkpoints = rows.filter(e => e.activity === step && e.event === 'checkpoint' && e.outcome === 'succeeded');
    return checkpoints.length === 1 && checkpoints[0].pid === worker.pid;
  });
  const drill = { runId, code, signal, killed: worker.pid, resumed: process.pid, preserved, before: before.length,
    replayed: result.replayed, outcome: result.outcome };
  save(join(dir, 'drill.json'), drill);
  console.log(JSON.stringify(drill));
  if (!preserved || before.length !== result.replayed || !rows.some(e => e.step === 'echo' && e.activity === 'echo' &&
      e.event === 'checkpoint' && e.pid === process.pid)) throw new Error('Recovery not verified');
}
