import { openJournal, runProbe } from '../../src/workflow/probe.ts';

const journal = await openJournal();
try {
  // Notify the parent only AFTER the real Omega SQLite commit. Block before Echo can start.
  await runProbe({
    get: key => journal.get(key),
    list: filter => journal.list(filter),
    async save(input) {
      const saved = await journal.save(input);
      const boundary = process.argv[2] === 'inflight' ? 'started' : 'succeeded';
      if (saved.stepId === 'scout' && saved.status === boundary) {
        process.send?.('committed');
        await new Promise(resolve => setTimeout(resolve, 60_000));
      }
      return saved;
    },
  }, 'daily-isolated');
} finally {
  journal.close();
}
