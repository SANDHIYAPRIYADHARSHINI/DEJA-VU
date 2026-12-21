import { ConfigurationError } from './integrations/omega.ts';
import { execute } from './workflow/probe.ts';

const [, , command = 'probe', runId] = process.argv;
try {
  const result = await execute(command, runId);
  console.log(JSON.stringify(result));
  if (result.status === 'failed') process.exitCode = 1;
} catch (error) {
  console.error(error instanceof ConfigurationError ? error.message : 'Workflow failed; check local configuration and state.');
  process.exitCode = 1;
}
