import { createHash } from 'node:crypto';
import { reserve } from './review.mjs';

// Durable local deduplication, plus a stable Discord nonce for ambiguous network retries.
// Keep legacy receipts as a conservative tombstone: they predate mode/timestamp columns.
export function reported(db, channel, campaign, mode) {
  return !!db
    .prepare(
      `SELECT 1 FROM dispatch WHERE campaign=? AND channel=? AND mode=?
    AND kind='report' AND delivered IS NOT NULL UNION ALL
    SELECT 1 FROM reports WHERE campaign=? AND channel=?`,
    )
    .get(campaign, channel, mode, campaign, channel);
}

async function dispatch(db, context, kind, identity, send, record) {
  const { campaign, channel, mode } = context;
  const key = createHash('sha256')
    .update(JSON.stringify([campaign, channel, mode, kind, identity]))
    .digest('hex')
    .slice(0, 24);
  const now = Date.now();
  const claim = db.prepare(`INSERT INTO dispatch(key,campaign,channel,mode,kind,started) VALUES(?,?,?,?,?,?)
    ON CONFLICT(key) DO UPDATE SET started=excluded.started
    WHERE delivered IS NULL AND (started IS NULL OR started < excluded.started-300000)`);
  if (!claim.run(key, campaign, channel, mode, kind, now).changes) return false;
  try {
    const sent = await send({ nonce: key, enforceNonce: true });
    db.exec('BEGIN IMMEDIATE');
    try {
      const updated = db
        .prepare('UPDATE dispatch SET delivered=? WHERE key=? AND started=? AND delivered IS NULL')
        .run(new Date().toISOString(), key, now);
      if (!updated.changes) throw new Error('Expired delivery lease');
      record?.(sent);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    return true;
  } finally {
    db.prepare('UPDATE dispatch SET started=NULL WHERE key=? AND started=? AND delivered IS NULL').run(
      key,
      now,
    );
  }
}

export async function notify(db, context, item, send) {
  const { campaign, channel, mode } = context;
  // Do not change the button ID when retrying an unacknowledged send.
  const id =
    reserve(db, campaign, item, mode, channel) ??
    db
      .prepare(
        `SELECT id FROM reviews
    WHERE campaign=? AND channel=? AND mode=? AND incident=? AND revision=? AND patch=? AND message IS NULL AND decision IS NULL`,
      )
      .get(campaign, channel, mode, item.incident, item.revision, item.patch)?.id;
  if (!id) return false;
  return dispatch(
    db,
    context,
    'card',
    id,
    (options) => send(id, options),
    (sent) => {
      if (
        !sent?.id ||
        !db.prepare('UPDATE reviews SET message=? WHERE id=? AND message IS NULL').run(sent.id, id).changes
      )
        throw new Error('Missing notification receipt');
    },
  );
}

export async function deliver(db, channel, campaign, send, mode = 'live') {
  if (reported(db, channel, campaign, mode)) return false;
  return dispatch(db, { channel, campaign, mode }, 'report', campaign, send);
}
