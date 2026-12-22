import { join } from 'node:path';
import { read, regular, runPath, uuid } from './files.ts';
import { incidentsReport, statusReport, verdictsReport } from './report.ts';

function inspect(command: string, dir: string) {
  function data(name: string): unknown {
    const path = join(dir, `${name}.json`);
    return regular(path, true) ? JSON.parse(read(path)) : null;
  }
  switch (command) {
    case 'status': return statusReport(data('summary'), data('progress'));
    case 'incidents': return incidentsReport(data('incidents'));
    case 'verdicts': return verdictsReport(data('verdicts'));
    default: throw new Error('Invalid command');
  }
}

const [, , command, requested] = process.argv;
try {
  if (command === 'run' || command === 'host' || command === 'resume') {
    if (process.argv.length !== (command === 'resume' ? 4 : 3)) throw new Error('Invalid arguments');
    const { createWorkflow, workflow } = await import('./workflow.ts');
    const runId = command === 'resume' ? requested : createWorkflow(command === 'host' ? 'host' : 'advisory');
    if (!runId || !uuid.test(runId)) throw new Error('Invalid ID');
    console.log(JSON.stringify({ runId }));
    const state = await workflow(runId, command === 'resume');
    console.log(JSON.stringify(statusReport(state)));
    if (!['ACCEPTED_LOCALLY', 'NO_INCIDENTS'].includes(state.outcome)) process.exitCode = 1;
  } else {
    if (!requested || !command) throw new Error('Invalid arguments');
    const result = inspect(command, runPath(requested));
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
