import { randomUUID } from 'node:crypto';
import { watch } from './watch.ts';
import { join } from 'node:path';
import { regular, save } from '../files.ts';
import { campaignPath, create, ledger, lock, stateOf, unfinished, type Ledger } from './storage.ts';

export function requestStop(base: string, id: string) {
  if (stateOf(base, id).status !== 'running') throw new Error('Not running');
  save(join(campaignPath(base, id), 'stop.json'), { requestedAt: new Date().toISOString() });
}

export type Services = {
  inspect: (log: Ledger) => Promise<void>;
  investigate: (log: Ledger, recovering: boolean) => Promise<void>;
  ready?: (id: string) => void;
};

// One lock covers *all* campaigns and shared memory, not just one Omega epoch.
export async function runCampaign(base: string, target: number | string, services: Services) {
  const owner = lock(base);
  let monitor: ReturnType<typeof watch> | undefined;
  try {
    const existing = unfinished(base);
    if (existing.some(id => id !== target)) throw new Error(`Resume unfinished campaign ${existing[0]}`);
    const state = typeof target === 'number' ? create(base, target) : stateOf(base, target);
    monitor = watch();
    const log = ledger(base, state, monitor.continuity);
    if (state.status !== 'running') throw new Error('Campaign already closed');
    let recovering = typeof target === 'string';
    if (!state.sequence) log.emit('campaign_started', { seed: state.seed, targetMs: state.targetMs });
    if (log.finalizing) {
      const stopped = regular(join(log.dir, 'stop.json'), true);
      log.emit(stopped ? 'campaign_stopped' : 'campaign_completed', { iterations: state.iteration, recovered: true },
        'offline', { status: stopped ? 'stopped' : 'completed' });
      return state;
    }
    if (recovering) log.emit('checkpoint_recovery', { iteration: state.iteration });
    services.ready?.(state.campaignId);
    const stop = () => requestStop(base, state.campaignId);
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
    try {
      if (!log.budget()) throw new Error('Resource limit');
      await services.inspect(log);
      for (;;) {
        if (!log.budget()) throw new Error('Resource limit');
        await services.investigate(log, recovering);
        recovering = false;
        const stopped = regular(join(log.dir, 'stop.json'), true);
        const finished = stopped || state.activeMs + state.waitingMs >= state.targetMs;
        log.emit('workflow_completed', { iteration: state.iteration }, 'processing',
          { iteration: state.iteration + 1, ...(finished ? {} : { runId: randomUUID() }) });
        if (finished) {
          log.emit(stopped ? 'campaign_stopped' : 'campaign_completed', { iterations: state.iteration },
            'offline', { status: stopped ? 'stopped' : 'completed' });
          break;
        }
      }
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      const reason = error instanceof Error && error.message === 'Resource limit' ? 'Disk reserve or campaign log limit reached' :
        code === 'ENOSPC' ? 'Disk full' : 'Workflow or evidence integrity failure; inspect last Omega checkpoint';
      log.emit('human_review', { reason }, 'offline', { status: 'review' });
    } finally {
      process.off('SIGINT', stop);
      process.off('SIGTERM', stop);
    }
    return state;
  } finally {
    owner.close();
    await monitor?.close();
  }
}
