import { DatabaseSync } from 'node:sqlite';

// Use a separate read-only connection, not the API, its queries or its in-memory state.
export function inspect(path: string) {
  const db = new DatabaseSync(path, { readOnly: true, timeout: 5000 });
  try {
    db.exec('BEGIN');
    const inventory = db.prepare('SELECT eventId, capacity, available, pricePaise FROM inventory').all();
    const bookings = db.prepare('SELECT id, requestId, customerId, eventId, amountPaise, status FROM bookings ORDER BY id').all();
    const payments = db.prepare('SELECT bookingId, amountPaise FROM payments ORDER BY bookingId').all();
    const refunds = db.prepare('SELECT bookingId, amountPaise FROM refunds ORDER BY bookingId').all();
    const confirmations = db.prepare('SELECT bookingId FROM confirmations ORDER BY bookingId').all();
    db.exec('COMMIT');
    return {
      capacity: inventory[0]?.capacity, available: inventory[0]?.available, pricePaise: inventory[0]?.pricePaise,
      bookings: bookings.length, payments: payments.length, refunds: refunds.length, confirmations: confirmations.length,
      paidPaise: payments.reduce((sum, row) => sum + Number(row.amountPaise), 0),
      refundedPaise: refunds.reduce((sum, row) => sum + Number(row.amountPaise), 0),
      rows: { inventory, bookings, payments, refunds, confirmations },
    };
  } finally {
    db.close();
  }
}

export type State = ReturnType<typeof inspect>;
