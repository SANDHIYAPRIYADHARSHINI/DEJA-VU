import { baseline, uuid } from '../files.ts';
import { executionMode } from '../mender.ts';
import { report } from './report.ts';
import { preflight, timeout } from './resources.ts';
import { requestStop, runCampaign } from './runner.ts';
import { duration, home, lock, stateOf } from './storage.ts';

const [, , command, ...args] = process.argv;
const id = args[0];
const print = (value: unknown) => console.log(JSON.stringify(value, null, 2));
try {
  const base = home();
  if (command === 'preflight' && !args.length) {
    const result = await preflight();
    print(result);
    if (!result.ready) process.exitCode = 1;
  } else if (command === 'start' || command === 'smoke' || command === 'resume') {
    executionMode('host');
    baseline();
    timeout('HTTP');
    timeout('MODEL');
    if (command === 'resume' && (args.length !== 1 || !id || !uuid.test(id))) throw new Error('Invalid campaign ID');
    const target = command === 'resume' ? id! : duration(command, args);
    const { inspect, investigate } = await import('./workflow.ts');
    const result = await runCampaign(base, target, { inspect, investigate, ready: campaignId => print({ campaignId }) });
    print(report(base, result.campaignId));
    if (result.status === 'review') process.exitCode = 1;
  } else if (id && uuid.test(id) && args.length === 1 && command === 'status') {
    const state = stateOf(base, id);
    let owner = 'unlocked';
    try { lock(base).close(); } catch { owner = 'busy or unavailable'; }
    print({ ...state, owner, lastEvidenceAgeMs: Date.now() - Date.parse(state.updatedAt) });
  } else if (id && uuid.test(id) && args.length === 1 && command === 'report') {
    print(report(base, id));
  } else if (id && uuid.test(id) && args.length === 1 && command === 'stop') {
    requestStop(base, id);
    print({ campaignId: id, stop: 'requested at workflow boundary' });
  } else throw new Error('Invalid campaign command or ID');
} catch (error) {
  const message = error instanceof Error ? error.message : '';
  const safe = /^(Host PowerShell only|Invalid campaign (?:duration|ID|command or ID|timeout)|Expected local Gemma configuration|Campaign already closed|Not running|Resume unfinished campaign [0-9a-f-]{36})$/;
  console.error(safe.test(message) ? message : 'Campaign blocked: check preflight, active owner, ID, storage and evidence integrity.');
  process.exitCode = 1;
}
