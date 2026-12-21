import { appendFileSync } from 'node:fs';
import type { AgentName } from '../contracts/index.ts';

type Event = 'started' | 'completed' | 'failed' | 'resumed';

// Accept only operational metadata. Never spread a prompt, error or provider response.
export function logEvent(file: string, runId: string, step: AgentName | 'workflow', event: Event): void {
  const record = { timestamp: new Date().toISOString(), runId, step, event, pid: process.pid };
  appendFileSync(file, `${JSON.stringify(record)}\n`, { encoding: 'utf8', mode: 0o600 });
}
