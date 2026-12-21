import { once } from 'node:events';
import { createApp } from '../sample-app/app.ts';
import { openStore } from '../sample-app/store.ts';

const [, , path, capacity, pauseId] = process.argv;
if (!path || !process.send) throw new Error('Expected an isolated scenario worker');
const db = openStore(path, Number(capacity));
let paused = false;
const app = createApp(db, async requestId => {
  if (requestId !== pauseId || paused) return;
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
