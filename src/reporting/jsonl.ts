import { appendFileSync } from 'node:fs';
import type { AgentName } from '../contracts/index.ts';

type Event = 'started' | 'completed' | 'failed' | 'resumed' | 'decision' | 'handover' | 'model' |
  'checkpoint' | 'scenario' | 'repair' | 'verdict' | 'reconciled';

type Metadata = Partial<Record<'activity' | 'durationMs' | 'from' | 'to' | 'outcome' | 'model' | 'responseDigest' |
  'scenarioId' | 'incidentId' | 'attempt' | 'patch' | 'replayed' | 'reference' | 'modelSteps', string | number>>;

// Accept only operational metadata. Never spread a prompt, error or provider response.
export function logEvent(file: string, runId: string, step: AgentName | 'workflow', event: Event, metadata?: Metadata): void {
  const record = { timestamp: new Date().toISOString(), runId, step, event, pid: process.pid, ...metadata };
  appendFileSync(file, `${JSON.stringify(record)}\n`, { encoding: 'utf8', mode: 0o600 });
}
