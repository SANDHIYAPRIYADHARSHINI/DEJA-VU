import { DatabaseSync } from 'node:sqlite';

export function openStore(path: string, capacity = 10) {
  const db = new DatabaseSync(path, { timeout: 5000 });
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS inventory (
        eventId TEXT PRIMARY KEY, name TEXT NOT NULL, pricePaise INTEGER NOT NULL CHECK(pricePaise > 0),
        capacity INTEGER NOT NULL CHECK(capacity > 0), available INTEGER NOT NULL CHECK(available BETWEEN 0 AND capacity)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS bookings (
        id INTEGER PRIMARY KEY, requestId TEXT NOT NULL, customerId TEXT NOT NULL,
        eventId TEXT NOT NULL REFERENCES inventory(eventId), amountPaise INTEGER NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('confirmed','cancelled'))
      ) STRICT;
      CREATE TABLE IF NOT EXISTS payments (
        bookingId INTEGER PRIMARY KEY REFERENCES bookings(id), amountPaise INTEGER NOT NULL CHECK(amountPaise > 0)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS refunds (
        bookingId INTEGER PRIMARY KEY REFERENCES payments(bookingId), amountPaise INTEGER NOT NULL CHECK(amountPaise > 0)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS confirmations (
        bookingId INTEGER PRIMARY KEY REFERENCES bookings(id)
      ) STRICT;
    `);
    db.prepare(`INSERT INTO inventory VALUES ('college-fest','College Festival',50000,?,?)
      ON CONFLICT(eventId) DO NOTHING`).run(capacity, capacity);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

function transaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function getBooking(db: DatabaseSync, id: number | bigint) {
  return db.prepare('SELECT * FROM bookings WHERE id = ?').get(id);
}

// Intentionally incomplete baseline: records the request ID but treats each delivery as a new purchase.
export function book(db: DatabaseSync, requestId: string, customerId: string, eventId: string) {
  return transaction(db, () => {
    const match1 = db.prepare('SELECT * FROM bookings WHERE requestId = ? AND customerId = ? AND eventId = ?').get(requestId, customerId, eventId);
    if (match1) return match1;
    const match2 = db.prepare('SELECT * FROM bookings WHERE requestId = ?').get(requestId);
    if (match2) return undefined;
    const event = db.prepare(`UPDATE inventory SET available = available - 1
      WHERE eventId = ? AND available > 0 RETURNING pricePaise`).get(eventId);
    if (!event) return undefined;
    if (typeof event.pricePaise !== 'number') throw new Error('Missing ticket price');
    const { lastInsertRowid: id } = db.prepare(`INSERT INTO bookings
      (requestId, customerId, eventId, amountPaise, status) VALUES (?,?,?,?,'confirmed')`)
      .run(requestId, customerId, eventId, event.pricePaise);
    // These ledger rows simulate a charge and a confirmation. No external effects.
    db.prepare('INSERT INTO payments VALUES (?,?)').run(id, event.pricePaise);
    db.prepare('INSERT INTO confirmations VALUES (?)').run(id);
    return getBooking(db, id);
  });
}

export function cancel(db: DatabaseSync, id: number) {
  return transaction(db, () => {
    const changed = db.prepare(`UPDATE bookings SET status = 'cancelled'
      WHERE id = ? AND status = 'confirmed' RETURNING eventId, amountPaise`).get(id);
    if (changed) {
      if (typeof changed.amountPaise !== 'number' || typeof changed.eventId !== 'string') {
        throw new Error('Incomplete booking');
      }
      db.prepare('INSERT INTO refunds VALUES (?,?)').run(id, changed.amountPaise);
      db.prepare('UPDATE inventory SET available = available + 1 WHERE eventId = ?').run(changed.eventId);
    }
    return getBooking(db, id);
  });
}
