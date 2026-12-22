import { join } from 'node:path';
import { read, regular, runPath } from './files.ts';

function status(summary: Record<string, unknown> | null,
  progress: { activities: { step: string; status: string; at: string }[] } | null) {
  if (!summary) return null;
  const last = progress?.activities.at(-1);
  if (last && summary.outcome === 'RUNNING') {
    summary.updatedAt = last.at;
    if (last.status === 'started') summary.pending = last.step;
    if (last.status === 'succeeded') summary.pending = `Continue after ${last.step}`;
    if (last.status === 'failed') {
      summary.outcome = 'REQUIRES_HUMAN_REVIEW';
      summary.pending = `Review failed activity: ${last.step}`;
    }
  }
  return { ...summary, progress };
}

const [, , command, requested] = process.argv;
try {
  if (command === 'run' || command === 'host' || command === 'resume') {
    if (process.argv.length !== (command === 'resume' ? 4 : 3)) throw new Error('Invalid arguments');
    const { createWorkflow, workflow } = await import('./workflow.ts');
    const runId = command === 'resume' ? requested : createWorkflow(command === 'host' ? 'host' : 'advisory');
    if (!runId) throw new Error('Missing ID');
    console.log(JSON.stringify({ runId }));
    const state = await workflow(runId, command === 'resume');
    console.log(JSON.stringify(state));
    if (!['ACCEPTED_LOCALLY', 'NO_INCIDENTS'].includes(state.outcome)) process.exitCode = 1;
  } else {
    if (!requested || !command || !['status', 'incidents', 'verdicts'].includes(command)) throw new Error('Invalid arguments');
    const dir = runPath(requested);
    function data(name: string) {
      const path = join(dir, `${name}.json`);
      return regular(path, true) ? JSON.parse(read(path)) : null;
    }
    const result = command === 'status' ? status(data('summary'), data('progress')) : data(command);
    console.log(JSON.stringify(result, null, 2));
    if (!result) process.exitCode = 1;
  }
} catch (error) {
  if (error instanceof Error && error.message === 'Historical contract') {
    console.error('Historical run is read-only. Inspect its saved verdict or start a new run under the current contract.');
  } else if (error instanceof Error && error.message === 'Host PowerShell only') {
    console.error('Use normal host PowerShell for a repair run or its recovery. Nested Tirion execution is disabled.');
  } else {
    console.error('Check the run UUID, verified baseline, DEJAVU_MODEL, active driver and durable evidence. No automatic retry.');
  }
  process.exitCode = 1;
}
