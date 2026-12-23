import { uuid } from '../files.ts';
import { verify } from './verify.ts';

const args = process.argv.slice(2);
const [mode, id, action, sha] = args;
try {
  const fresh = args.length === 0 || (args.length === 1 && mode === '--reuse');
  const resume = mode === '--resume' && id && uuid.test(id) &&
    (args.length === 2 || (args.length === 4 && action === '--approve-release' && sha && /^[a-f0-9]{40}$/.test(sha)));
  if (!fresh && !resume) throw new Error('Invalid integration arguments');
  const result = await verify({ reuse: mode === '--reuse', ...(id && { id }), ...(sha && { approve: sha }) });
  if (result.state !== 'eligible') process.exitCode = 2;
} catch (error) {
  const known = ['Invalid integration arguments', 'Expected local Gemma configuration', 'Changed Git base',
    'Invalid integration run', 'Host PowerShell only', 'Baseline evidence mismatch', 'Changed attempt or verification copy',
    'Candidate drift', 'Activity failed closed; review local evidence', 'Omega epoch failed', 'Terminal journal failure requires review'];
  console.error('Release blocked:', error instanceof Error && known.includes(error.message) ? error.message : 'Check local Git, Omega journal and verification evidence.');
  process.exitCode = 1;
}
