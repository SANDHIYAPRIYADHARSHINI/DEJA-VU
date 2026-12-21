import { DatabaseSync } from 'node:sqlite';
import type { Handover, ReliabilityContract } from '../contracts/index.ts';
import { ask, type Provider } from '../integrations/omega.ts';

// A small contract for a disposable SQLite fixture, not the booking application.
export const contract = {
  id: 'local-duplicate-v1', operation: 'record request', failure: 'duplicate',
  requirements: ['Two inserts with the same request ID must create exactly one row.'],
} as const satisfies ReliabilityContract;

export async function scout(provider?: Provider): Promise<string> {
  return provider
    ? ask(provider, 'scout', 'In one sentence identify the reliability risk in this contract.', contract)
    : `${contract.operation}: ${contract.failure} — ${contract.requirements[0]}`;
}

export async function echo(handover: Handover, provider?: Provider): Promise<string> {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec('CREATE TABLE requests (id TEXT PRIMARY KEY)');
    const insert = db.prepare('INSERT INTO requests VALUES (?) ON CONFLICT(id) DO NOTHING');
    const first = insert.run('probe').changes;
    const second = insert.run('probe').changes;
    const rows = db.prepare('SELECT COUNT(*) AS n FROM requests').get()?.n;
    if (first !== 1 || second !== 0 || rows !== 1) throw new Error('Duplicate probe failed.');
    return provider
      ? await ask(provider, 'echo', 'Explain in one sentence how these observed counts relate to Scout’s contract.',
        { handover, first, second, rows })
      : `${handover.contract.id}: two attempts, ${rows} row.`;
  } finally {
    db.close();
  }
}
