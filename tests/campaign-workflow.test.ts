import { mkdtempSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, vi } from 'vitest';
import { exact, files, model, runPath, sample, verified } from '../phase3/files.ts';
import * as launcher from '../phase3/mender.ts';
import * as resources from '../phase3/campaign/resources.ts';
import * as knowledge from '../phase3/campaign/memory.ts';
import * as fixtures from '../verification/run.ts';
import { runCampaign } from '../phase3/campaign/runner.ts';
import { investigate } from '../phase3/campaign/workflow.ts';
import { report } from '../phase3/campaign/report.ts';

test('offline campaign: Omega and real Echo continue without model advice; no launch or acceptance is synthesized',
  { timeout: 180_000 }, async ({ onTestFinished }) => {
    const base = mkdtempSync(resolve('runs/offline-campaign-'));
    const cleanup = [base];
    const createRun = fixtures.newRun;
    onTestFinished(() => {
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
      for (const path of cleanup) rmSync(path, { recursive: true, force: true, maxRetries: 3 });
    });
    vi.stubEnv('DEJAVU_MODEL', model);
    vi.spyOn(fixtures, 'newRun').mockImplementation(() => {
      const run = createRun();
      cleanup.push(run.directory);
      return run;
    });
    vi.spyOn(resources, 'ollama').mockResolvedValue('Local Ollama unavailable');
    vi.spyOn(knowledge, 'historical').mockReturnValue(null);
    const launch = vi.spyOn(launcher, 'mend').mockImplementation(() => { throw new Error('Unexpected generation'); });
    const state = await runCampaign(base, 1, { inspect: async () => {}, investigate });
    const summary = report(base, state.campaignId);
    expect(launch).not.toHaveBeenCalled();
    if (fixtures.applicationRevision() !== verified) {
      // A verifier tree contains only the three application files, not the
      // checkout marker. It must still be refused as a generation baseline.
      exact(sample, files);
      expect(state.status).toBe('review');
      expect(summary).toMatchObject({ workflowsCompleted: 0, scenariosExecuted: 0, repairAttempts: 0, verifiedRepairs: 0 });
      expect(summary.outstandingHumanDecisions).toHaveLength(1);
      return;
    }
    cleanup.push(runPath(state.runId));
    expect(state.status).toBe('completed');
    expect(summary).toMatchObject({ scenariosExecuted: 8, distinctDefects: 1, repairAttempts: 0,
      verifiedRepairs: 0, mergeEligible: false });
    expect(summary.integrationFailures).toBeGreaterThan(0);
    expect(knowledge.memory(base).risks().sort()).toEqual(['SC-002', 'SC-003', 'SC-007', 'SC-008']);
  });
