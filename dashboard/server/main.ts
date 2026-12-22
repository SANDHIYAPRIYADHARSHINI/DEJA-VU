import { join } from 'node:path';
import { root } from '../../phase3/files.ts';
import { service } from './api.ts';

const port = Number(process.env.DEJAVU_DASHBOARD_PORT ?? 4173);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid dashboard port');
const server = service(join(root, 'runs'), join(root, 'dashboard', 'dist'));
server.on('error', () => {
  console.error(
    `Control room could not bind to loopback port ${port}. Check for another instance or set DEJAVU_DASHBOARD_PORT.`,
  );
  process.exitCode = 1;
});
server.listen(port, '127.0.0.1', () => console.log(`DÉJÀ VU  ·  http://127.0.0.1:${port}  ·  read-only`));
