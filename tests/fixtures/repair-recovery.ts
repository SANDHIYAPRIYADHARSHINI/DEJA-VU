import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { runPath } from '../../phase3/files.ts';
import { activity, drive } from '../../phase3/journal.ts';

// Exercise only the reservation boundary. No model, generation, or candidate.
const id = process.argv[2]!;
await drive(id, false, driver => driver.execute([
  activity('mender-reservation', 'mender', async () => {
    mkdirSync(join(runPath(id), 'reservation'));
    process.send?.('reserved');
    await new Promise(resolve => setTimeout(resolve, 90_000));
    throw new Error('Expected process termination');
  }),
]), undefined, 'host');
