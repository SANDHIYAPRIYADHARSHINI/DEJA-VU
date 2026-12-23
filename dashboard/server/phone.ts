import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { regular } from '../../phase3/files.ts';

import type { Campaign } from './data.ts';

export type Rehearsal = { decided: string; revision: string };
export type Delivery = { mode: 'live' | 'demo'; kind: 'card' | 'report'; delivered: string };

export type PhoneReview = {
  revision: string;
  decision: 'approve' | 'reject';
  mode: 'live' | 'demo';
  decided: string;
};

// Only an acknowledged, post-campaign demo decision may cross the static export boundary.
export function rehearsal(runs: string, c: Campaign): Rehearsal | undefined {
  const path = join(runs, 'discord-reviews.sqlite');
  if (c.status !== 'completed' || !regular(path, true)) return undefined;
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const rows = db
      .prepare(
        `SELECT incident,revision,patch,decided FROM reviews WHERE campaign=?
      AND mode='demo' AND decision='approve' AND message IS NOT NULL AND reviewer IS NOT NULL
      ORDER BY decided DESC LIMIT 20`,
      )
      .all(c.id);
    for (const { incident, revision, patch, decided } of rows) {
      if (typeof decided !== 'string' || !(Date.parse(decided) > Date.parse(c.updated))) continue;
      const review = c.events.findLast((e) => e.repair?.fingerprint === incident)?.repair;
      if (
        review?.verdict === 'ACCEPTED_LOCALLY' &&
        review.passed &&
        review.typecheck &&
        !review.regression &&
        review.revision &&
        review.revision === revision &&
        review.patch &&
        review.patch === patch
      )
        return { decided: new Date(decided).toISOString(), revision };
    }
    return undefined;
  } finally {
    db.close();
  }
}

export function deliveries(runs: string, id: string): Delivery[] {
  const path = join(runs, 'discord-reviews.sqlite');
  if (!regular(path, true)) return [];
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='dispatch'").get()) return [];
    return db
      .prepare(
        'SELECT mode,kind,delivered FROM dispatch WHERE campaign=? AND delivered IS NOT NULL ORDER BY delivered DESC LIMIT 20',
      )
      .all(id)
      .flatMap(({ mode, kind, delivered }) => {
        if (
          (mode !== 'live' && mode !== 'demo') ||
          (kind !== 'card' && kind !== 'report') ||
          typeof delivered !== 'string' ||
          !Number.isFinite(Date.parse(delivered))
        )
          return [];
        return [{ mode, kind, delivered: new Date(delivered).toISOString() }];
      });
  } finally {
    db.close();
  }
}

export function phoneReviews(runs: string, id: string): PhoneReview[] {
  const path = join(runs, 'discord-reviews.sqlite');
  if (!regular(path, true)) return [];
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const rows = db
      .prepare(
        'SELECT revision, decision, mode, decided FROM reviews WHERE campaign=? AND decision IS NOT NULL ORDER BY decided DESC LIMIT 20',
      )
      .all(id);
    return rows.flatMap(({ revision, decision, mode, decided }) => {
      if (
        typeof revision !== 'string' ||
        !/^sha256:[a-f0-9]{64}$/.test(revision) ||
        (decision !== 'approve' && decision !== 'reject') ||
        (mode !== 'live' && mode !== 'demo') ||
        typeof decided !== 'string' ||
        !Number.isFinite(Date.parse(decided))
      )
        return [];
      return [{ revision, decision, mode, decided: new Date(decided).toISOString() }];
    });
  } finally {
    db.close();
  }
}
