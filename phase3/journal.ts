import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { planOmegaDurableTaskRecovery, runOmegaDurableTaskEpoch, SqliteOmegaDurableTaskJournalStore,
  type JsonValue, type OmegaDurableTaskJournalStore, type OmegaDurableTaskStepDefinition } from '@future-agi/omega-core';
import type { AgentName } from '../src/contracts/index.ts';
import type { ExecutionMode } from './mender.ts';
import { logEvent } from '../src/reporting/jsonl.ts';
import { model, regular, runPath, save, verified } from './files.ts';

const taskId = 'booking-repair-v2';
type Results = Readonly<Record<string, JsonValue>>;
export type Step = OmegaDurableTaskStepDefinition;
export type Notify = (step: string) => Promise<void>;

export function prior<T>(results: Results, id: string): T {
  if (!Object.hasOwn(results, id)) throw new Error('Missing handover');
  return results[id] as T;
}

export function activity(stepId: string, agent: AgentName, work: (results: Results) => Promise<unknown>): Step {
  return { stepId, stepKind: 'activity', input: { model, agent, verified },
    async handler({ priorResults }) {
      try {
        return { result: JSON.parse(JSON.stringify(await work(priorResults))) };
      } catch { throw new Error('Activity failed closed; review local evidence'); }
    } };
}

function database(dir: string, name: string) {
  const path = join(dir, name);
  for (const suffix of ['', '-wal', '-shm', '-journal']) regular(path + suffix, true);
  return path;
}

export async function drive<T>(runId: string, resume: boolean, work: (run: ReturnType<typeof driver>) => Promise<T>,
  notify?: Notify, mode: ExecutionMode = 'advisory') {
  const dir = runPath(runId);
  // The OS releases this independent lock when a driver is killed. Only its
  // successor may reclaim Omega's started activity; a live owner cannot be evicted.
  const lock = new DatabaseSync(database(dir, 'owner.sqlite'), { timeout: 0 });
  try {
    lock.exec('BEGIN IMMEDIATE');
    const journal = await SqliteOmegaDurableTaskJournalStore.open(database(dir, 'omega.sqlite'));
    try {
      const existing = await journal.list({ taskId, epochId: runId });
      if (existing.length && !resume) throw new Error('Use resume for an existing workflow');
      for (const { input } of existing) {
        if (!input || typeof input !== 'object' || Array.isArray(input) || input.model !== model || input.verified !== verified ||
            (input.mode === undefined ? 'advisory' : input.mode) !== mode) throw new Error('Changed workflow identity');
      }
      return await work(driver(runId, journal, resume, mode, notify));
    }
    finally { journal.close(); }
  } finally { lock.close(); }
}

function driver(runId: string, journal: OmegaDurableTaskJournalStore, resume: boolean, mode: ExecutionMode, notify?: Notify) {
  const dir = runPath(runId);
  const file = join(dir, 'events.jsonl');
  regular(file, true);
  const progress = new Map<string, { step: string; status: string; at: string }>();
  let recovered = false;
  let replayed = 0;
  const filter = { taskId, epochId: runId };
  const tracked: OmegaDurableTaskJournalStore = {
    get: key => journal.get(key), list: query => journal.list(query),
    async save(input) {
      const saved = await journal.save(input);
      const { stepId: step, status, createdAt, updatedAt: at } = saved;
      progress.set(step, { step, status, at });
      save(join(dir, 'progress.json'), { runId, activities: [...progress.values()] });
      const agent = step.split('-')[0] as AgentName;
      logEvent(file, runId, agent, status === 'started' ? 'started' : 'checkpoint', {
        activity: step, outcome: status, durationMs: Date.parse(at) - Date.parse(createdAt) });
      if (status === 'succeeded') await notify?.(step);
      return saved;
    },
  };
  async function execute(steps: Step[]) {
    const takeOverStepIds: string[] = [];
    if (resume && !recovered) {
      const records = await journal.list(filter);
      const expectedStepIds = [...new Set([...records.map(r => r.stepId), ...steps.map(s => s.stepId)])];
      const plan = await planOmegaDurableTaskRecovery({ ...filter, journal, expectedStepIds });
      if (plan.counts.failed || plan.counts.compensated) throw new Error('Terminal journal failure requires review');
      for (const r of records) {
        progress.set(r.stepId, { step: r.stepId, status: r.status, at: r.updatedAt });
      }
      replayed = plan.counts.succeeded;
      logEvent(file, runId, 'workflow', 'resumed', { replayed });
      recovered = true;
    }
    // Epoch extensions replay already committed producers, including on resume.
    // Takeover is safe only while this process holds the exclusive driver lock.
    for (const { step, status } of progress.values()) {
      if (status === 'started') takeOverStepIds.push(step);
    }
    // Keep the original advisory activity identity for backward-compatible replay.
    const bound = mode === 'host' ? steps.map(step => ({ ...step,
      input: { model, verified, mode, agent: step.stepId.split('-')[0]! } })) : steps;
    const receipt = await runOmegaDurableTaskEpoch({ ...filter, steps: bound, journal: tracked, takeOverStepIds });
    if (receipt.status !== 'succeeded') throw new Error('Omega epoch failed');
    return Object.fromEntries(receipt.steps.map(s => [s.stepId, s.result!])) as Results;
  }
  return { execute, replayed: () => replayed };
}
