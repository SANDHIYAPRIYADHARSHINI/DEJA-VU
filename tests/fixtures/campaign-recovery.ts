import { runCampaign } from '../../phase3/campaign/runner.ts';
import { activity, drive } from '../../phase3/journal.ts';
import { runPath } from '../../phase3/files.ts';

const base = process.argv[2]!;
await runCampaign(base, 60_000, {
  inspect: async () => {},
  investigate: async log => {
    const { campaignId, runId } = log.state;
    runPath(runId, true);
    await drive(runId, false, driver => driver.execute([
      activity('scout', 'scout', async () => process.pid),
    ]), async () => {
      process.send?.({ campaignId, runId });
      await new Promise(resolve => process.once('message', resolve));
    });
  },
});
