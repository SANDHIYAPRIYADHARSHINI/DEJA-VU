import { mkdirSync } from 'node:fs';
import { createApp } from './app.ts';
import { openStore } from './store.ts';

mkdirSync('runs', { recursive: true });
const path = 'runs/booking.sqlite';
const db = openStore(path);
if (process.argv[2] === 'init') {
  console.log(JSON.stringify({ path, inventory: db.prepare('SELECT * FROM inventory').all() }));
  db.close();
} else {
  const server = createApp(db).listen(3000, '127.0.0.1', () => {
    console.log('Baseline booking API listening on 127.0.0.1:3000 (simulated payments only)');
  });
  server.on('close', () => db.close());
  process.once('SIGINT', () => server.close());
  process.once('SIGTERM', () => server.close());
}
