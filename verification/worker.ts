import { once } from 'node:events';
import { createApp } from '../sample-app/app.ts';
import { openStore } from '../sample-app/store.ts';
import { scenarioCapacity } from './contract.ts';
import { requireScenario, workerDatabase } from './storage.ts';

if (process.argv.length !== 2 || !process.send) throw new Error('Expected a worker with no arguments and an IPC parent');
const [setup]: unknown[] = await once(process, 'message');
if (!setup || typeof setup !== 'object' || !('scenarioId' in setup) || !('pause' in setup) ||
    typeof setup.pause !== 'boolean' || Object.keys(setup).some(key => !['scenarioId', 'pause', 'capacity'].includes(key))) {
  throw new Error('Invalid worker configuration');
}
const id = requireScenario(setup.scenarioId);
const pause = setup.pause;
const capacity = 'capacity' in setup ? setup.capacity : scenarioCapacity(id);
if (typeof capacity !== 'number' || !Number.isSafeInteger(capacity) || capacity < 1 || capacity > 32) {
  throw new Error('Invalid worker configuration');
}
const db = openStore(workerDatabase(id), capacity);
let paused = false;
const app = createApp(db, async requestId => {
  if (!pause || paused) return;
  paused = true;
  const release = once(process, 'message');
  process.send?.({ committed: requestId });
  await release;
});
const server = app.listen(0, '127.0.0.1', () => {
  const address = server.address();
  if (address && typeof address === 'object') process.send?.({ port: address.port });
});
process.once('disconnect', () => {
  server.close(() => db.close());
  server.closeAllConnections();
});
