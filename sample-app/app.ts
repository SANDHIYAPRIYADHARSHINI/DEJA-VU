import express, { type ErrorRequestHandler } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { book, cancel, getBooking } from './store.ts';

function validKey(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(value);
}

export function createApp(db: DatabaseSync, afterCommit?: (requestId: string) => Promise<void>) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '4kb' }));
  app.get('/health', (_req, res) => res.json({ status: 'ok' }));
  app.get('/events', (_req, res) => res.json(db.prepare('SELECT * FROM inventory ORDER BY eventId').all()));
  app.post('/bookings', async (req, res) => {
    const { requestId, customerId, eventId } = req.body ?? {};
    if (!validKey(requestId) || !validKey(customerId) || eventId !== 'college-fest') {
      return res.status(400).json({ error: 'invalid_booking' });
    }
    const booking = book(db, requestId, customerId, eventId);
    if (!booking) return res.status(409).json({ error: 'sold_out' });
    // The test worker can pause here, after SQLite COMMIT and before any HTTP bytes are sent.
    await afterCommit?.(requestId);
    return res.status(201).json(booking);
  });
  app.param('id', (_req, res, next, id: string) => {
    if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) {
      return res.status(400).json({ error: 'invalid_id' });
    }
    next();
  });
  app.get('/bookings/:id', (req, res) => {
    const booking = getBooking(db, Number(req.params.id));
    return booking ? res.json(booking) : res.status(404).json({ error: 'not_found' });
  });
  app.post('/bookings/:id/cancel', (req, res) => {
    const booking = cancel(db, Number(req.params.id));
    return booking ? res.json(booking) : res.status(404).json({ error: 'not_found' });
  });
  const handleError: ErrorRequestHandler = (error, _req, res, _next) => {
    const status = [400, 413, 415].includes(error.status) ? error.status : 500;
    res.status(status).json({ error: status === 500 ? 'internal_error' : 'invalid_body' });
  };
  app.use(handleError);
  return app;
}
