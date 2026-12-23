import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { root } from '../phase3/files.ts';
import { stateOf, campaignPath, events } from '../phase3/campaign/storage.ts';
import { aggregate } from '../phase3/campaign/report.ts';

const hash = /^sha256:[a-f0-9]{64}$/;
function passed(d) {
  const checks = d.regressions;
  return (
    d.verdict === 'ACCEPTED_LOCALLY' &&
    hash.test(d.candidateRevision) &&
    hash.test(d.patchDigest) &&
    checks?.passed === true &&
    checks.typecheck === true &&
    !d.regression &&
    Number.isSafeInteger(checks.tests) &&
    checks.tests > 0 &&
    (checks.failedTests ?? 0) === 0 &&
    !checks.failures?.length
  );
}

export function requests(rows) {
  const latest = new Map();
  for (const { event, runId, data: d } of rows) {
    if (!/^INC-[a-f0-9]{16}$/.test(d.fingerprint)) continue;
    const old = latest.get(d.fingerprint);
    if (event === 'verification_passed' && passed(d)) {
      latest.set(d.fingerprint, {
        incident: d.fingerprint,
        revision: d.candidateRevision,
        patch: d.patchDigest,
        tests: d.regressions.tests,
        runId,
        pending: false,
      });
    } else if (
      event === 'candidate_quality_gate' &&
      old &&
      old.runId === runId &&
      old.revision === d.candidateRevision &&
      (d.patchDigest === undefined || old.patch === d.patchDigest) &&
      (d.remote === undefined || d.remote === 'unknown') &&
      d.humanApproval === 'not granted' &&
      d.local === 'ACCEPTED_LOCALLY' &&
      d.mergeEligible === false
    ) {
      old.pending = true;
    } else if (
      [
        'candidate_quality_gate',
        'generation_started',
        'repair_attempt',
        'repair_reused',
        'candidate_rejected',
        'integration_failure',
        'verification_passed',
      ].includes(event)
    ) {
      latest.delete(d.fingerprint);
    }
  }
  return [...latest.values()].filter((r) => r.pending);
}

// A total is not a pass count. Only fully passing suites establish every test passed.
export function testPasses(repairs, total) {
  if (!total) return null;
  let confirmed = 0;
  for (const { regressions: suite } of repairs) {
    if (!suite) continue;
    if (
      suite.passed !== true ||
      suite.failedTests ||
      suite.failures?.length ||
      !Number.isSafeInteger(suite.tests) ||
      suite.tests < 0
    )
      return null;
    confirmed += suite.tests;
  }
  return confirmed === total ? confirmed : null;
}

export function readCampaign(id) {
  const base = join(root, 'runs', 'campaigns');
  const state = stateOf(base, id);
  const rows = events(campaignPath(base, id), state);
  const closed = {
    completed: 'campaign_completed',
    stopped: 'campaign_stopped',
    review: 'human_review',
  };
  if (
    !rows.length ||
    rows.length !== state.sequence ||
    rows[0].event !== 'campaign_started' ||
    (state.status !== 'running' && closed[state.status] !== rows.at(-1).event)
  )
    throw new Error('Campaign updating');
  return {
    state,
    requests: state.status === 'review' ? [] : requests(rows),
    summary: () => {
      const { summary, repairs } = aggregate(state, rows);
      return {
        ...summary,
        passedTests: testPasses(repairs, summary.regressionTests),
        checkpoints: rows.filter((r) => r.event === 'checkpoint').length,
      };
    },
    issues: [
      ...new Set(
        rows.flatMap((row) => (row.event === 'incident' ? row.data.violatedInvariants : [])),
      ),
    ],
  };
}

export const storePath = join(root, 'runs', 'discord-reviews.sqlite');
export function openStore(path = storePath) {
  const db = new DatabaseSync(path, { timeout: 2000 });
  db.exec(`CREATE TABLE IF NOT EXISTS dispatch(
    key TEXT PRIMARY KEY, campaign TEXT, channel TEXT, mode TEXT, kind TEXT, started INTEGER, delivered TEXT);
    CREATE TABLE IF NOT EXISTS subscriptions(channel TEXT PRIMARY KEY, since INTEGER);
    CREATE TABLE IF NOT EXISTS deliveries(campaign TEXT, channel TEXT, started INTEGER, PRIMARY KEY(campaign,channel));
    CREATE TABLE IF NOT EXISTS reviews(
    id TEXT PRIMARY KEY, campaign TEXT, incident TEXT, revision TEXT, patch TEXT, mode TEXT,
    channel TEXT, message TEXT, decision TEXT, reviewer TEXT, decided TEXT,
    UNIQUE(campaign,incident,revision,patch,mode,channel));
    CREATE TABLE IF NOT EXISTS reports(campaign TEXT, channel TEXT, PRIMARY KEY(campaign,channel))`);
  return db;
}

export function reserve(db, campaign, r, mode, channel) {
  const id = randomUUID();
  const result = db
    .prepare(
      'INSERT OR IGNORE INTO reviews(id,campaign,incident,revision,patch,mode,channel) VALUES(?,?,?,?,?,?,?)',
    )
    .run(id, campaign, r.incident, r.revision, r.patch, mode, channel);
  return result.changes ? id : null;
}

export function decide(db, ctx, currentRequests) {
  const { id, action, actor, owner, channel, message, campaign, mode } = ctx;
  if (!actor || actor !== owner || !['approve', 'reject'].includes(action)) return false;
  const row = db
    .prepare(
      'SELECT * FROM reviews WHERE id=? AND campaign=? AND mode=? AND channel=? AND message=? AND decision IS NULL',
    )
    .get(id, campaign, mode, channel, message);
  if (
    !row ||
    !currentRequests.some(
      (r) => r.incident === row.incident && r.revision === row.revision && r.patch === row.patch,
    )
  )
    return false;
  return (
    db
      .prepare('UPDATE reviews SET decision=?,reviewer=?,decided=? WHERE id=? AND decision IS NULL')
      .run(action, actor, new Date().toISOString(), id).changes === 1
  );
}
