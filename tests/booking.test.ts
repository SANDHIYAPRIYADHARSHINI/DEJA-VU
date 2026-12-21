import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { createApp } from '../sample-app/app.ts';
import { openStore } from '../sample-app/store.ts';
import { inspect } from '../verification/state.ts';

const purchase = { requestId: 'abc', customerId: 'student-1', eventId: 'college-fest' };
let dir: string;
let path: string;
let db: ReturnType<typeof openStore>;

beforeEach(() => {
  dir = mkdtempSync('runs/api-');
  path = join(dir, 'tickets.sqlite');
  db = openStore(path, 1);
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

test('the festival price comes from inventory and booking and refund records survive reopening', async () => {
  const api = request(createApp(db));
  await api.get('/health').expect(200, { status: 'ok' });
  const events = await api.get('/events').expect(200);
  expect(events.body).toMatchObject([{ eventId: purchase.eventId, available: 1, pricePaise: 50000 }]);
  const created = await api.post('/bookings').send({ ...purchase, amountPaise: 1 }).expect(201);
  expect(created.body).toEqual({ ...purchase, id: 1, amountPaise: 50000, status: 'confirmed' });
  await api.post('/bookings').send({ ...purchase, requestId: 'xyz' }).expect(409, { error: 'sold_out' });
  db.close();
  db = openStore(path);
  const restarted = request(createApp(db));
  await restarted.get('/bookings/1').expect(200, created.body);
  await restarted.post('/bookings/1/cancel').expect(200, { ...created.body, status: 'cancelled' });
  db.close();
  db = openStore(path);
  await request(createApp(db)).post('/bookings/1/cancel').expect(200);
  expect(inspect(path)).toMatchObject({ capacity: 1, available: 1, payments: 1, confirmations: 1,
    paidPaise: 50000, refundedPaise: 50000, refunds: 1, rows: { bookings: [{ status: 'cancelled' }] } });
});

test('invalid requests and missing bookings have no side effects', async () => {
  const api = request(createApp(db));
  await api.post('/bookings').set('Content-Type', 'application/json').send('{').expect(400);
  await api.post('/bookings').send({ ...purchase, requestId: '' }).expect(400);
  await api.post('/bookings').send({ ...purchase, customerId: 42 }).expect(400);
  await api.post('/bookings').send({ ...purchase, eventId: 'missing' }).expect(400);
  await api.get('/bookings/1e2').expect(400);
  await api.get('/bookings/2').expect(404);
  await api.post('/bookings/2/cancel').expect(404);
  expect(inspect(path)).toMatchObject({ available: 1, bookings: 0, payments: 0, refunds: 0, confirmations: 0 });
});

test('a failed confirmation rolls back inventory, booking and payment together', async () => {
  db.exec(`CREATE TRIGGER reject BEFORE INSERT ON confirmations BEGIN SELECT RAISE(ABORT, 'test'); END`);
  await request(createApp(db)).post('/bookings').send(purchase).expect(500, { error: 'internal_error' });
  expect(inspect(path)).toMatchObject({ available: 1, bookings: 0, payments: 0, confirmations: 0 });
});
