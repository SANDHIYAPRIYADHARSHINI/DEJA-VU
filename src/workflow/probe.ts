import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import {
  planOmegaDurableTaskRecovery, planOmegaDurableTaskSchedule,
  runOmegaDurableTaskEpoch, SqliteOmegaDurableTaskJournalStore,
  type OmegaDurableTaskJournalStore,
} from '@future-agi/omega-core';
import { contract, echo, scout } from '../agents/probe.ts';
import type { WorkflowCheckpoint } from '../contracts/index.ts';
import { ConfigurationError, liveProvider, type Provider } from '../integrations/omega.ts';
import { logEvent } from '../reporting/jsonl.ts';

const taskId = contract.id;
const expectedStepIds = ['scout', 'echo'];
const events = 'runs/events.jsonl';

export async function openJournal() {
  mkdirSync('runs', { recursive: true });
  return SqliteOmegaDurableTaskJournalStore.open('runs/checkpoints.sqlite');
}

export async function runProbe(journal: OmegaDurableTaskJournalStore, runId: string, provider?: Provider) {
  async function checkpoint(step: 'scout' | 'echo', work: () => Promise<string>) {
    logEvent(events, runId, step, 'started');
    const summary = await work();
    const result = { runId, step, completedAt: new Date().toISOString(), summary } satisfies WorkflowCheckpoint;
    logEvent(events, runId, step, 'completed');
    return { result };
  }

  const input = { model: provider?.id ?? null, contractId: contract.id };
  const receipt = await runOmegaDurableTaskEpoch({
    taskId, epochId: runId, journal,
    steps: [
      { stepId: 'scout', stepKind: 'activity', input,
        handler: () => checkpoint('scout', () => scout(provider)) },
      { stepId: 'echo', stepKind: 'activity', input,
        handler: ({ priorResults }) => checkpoint('echo', () => {
          const previous = priorResults.scout;
          if (!previous || typeof previous !== 'object' || Array.isArray(previous) ||
              previous.runId !== runId || previous.step !== 'scout' || typeof previous.summary !== 'string') {
            throw new Error('Invalid Scout checkpoint.');
          }
          return echo({ runId, from: 'scout', to: 'echo', contract, summary: previous.summary }, provider);
        }) },
    ],
  });
  logEvent(events, runId, 'workflow', receipt.status === 'succeeded' ? 'completed' : 'failed');
  return receipt;
}

export async function execute(command: string, requestedId?: string) {
  if (!['probe', 'live', 'recover', 'daily'].includes(command)) {
    throw new ConfigurationError('Usage: probe | live | daily | recover <run-id>');
  }
  const journal = await openJournal();
  try {
    let runId: string = randomUUID();
    let provider = command === 'live' ? liveProvider(process.env) : undefined;
    if (command === 'recover') {
      if (!requestedId) throw new ConfigurationError('Pass an existing run ID to recover.');
      const [record] = await journal.list({ taskId, epochId: requestedId, stepId: 'scout' });
      const input = record?.input;
      if (!input || typeof input !== 'object' || Array.isArray(input) || input.contractId !== contract.id) {
        throw new ConfigurationError('No matching checkpoint.');
      }
      const plan = await planOmegaDurableTaskRecovery({ taskId, epochId: requestedId, journal, expectedStepIds });
      // A committed result is replayable. An interrupted activity may already have caused a side effect.
      if (plan.counts.started || plan.counts.failed || plan.counts.compensated) {
        throw new ConfigurationError('Run requires review. Refusing to repeat an unresolved activity.');
      }
      if (input.model !== null) {
        provider = liveProvider(process.env);
        if (input.model !== provider.id) throw new ConfigurationError('Restore the original DEJAVU_MODEL.');
      }
      runId = requestedId;
    } else if (command === 'daily') {
      const records = await journal.list({ taskId, stepId: 'scout' });
      const previous = records.filter(record => record.epochId.startsWith('daily-')).at(-1);
      const [completed] = previous ? await journal.list({ taskId, epochId: previous.epochId,
        stepId: 'echo', status: 'succeeded' }) : [];
      if (previous && !completed) {
        throw new ConfigurationError(`Review or recover the unfinished scheduled run: ${previous.epochId}`);
      }
      const plan = planOmegaDurableTaskSchedule({ taskId, cadence: 'daily', epochPrefix: 'daily',
        expectedStepIds, ...(completed && { lastRunAt: completed.updatedAt }) });
      if (!plan.due) return { status: 'not_due', nextRunAt: plan.dueState.nextRunAt };
      runId = plan.nextEpochId;
    }
    logEvent(events, runId, 'workflow', command === 'recover' ? 'resumed' : 'started');
    const receipt = await runProbe(journal, runId, provider);
    return { runId, status: receipt.status, counts: receipt.counts };
  } finally {
    journal.close();
  }
}
