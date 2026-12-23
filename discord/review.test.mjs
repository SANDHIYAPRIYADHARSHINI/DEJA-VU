import test from 'node:test';
import assert from 'node:assert/strict';
import { requests, openStore, reserve, decide } from './review.mjs';

const data = {
  fingerprint: 'INC-1234567890abcdef',
  candidateRevision: 'sha256:' + 'a'.repeat(64),
  patchDigest: 'sha256:' + 'b'.repeat(64),
  verdict: 'ACCEPTED_LOCALLY',
  regressions: { passed: true, typecheck: true, tests: 175 },
};
const pair = [
  { event: 'verification_passed', runId: '1', data },
  {
    event: 'candidate_quality_gate',
    runId: '1',
    data: { ...data, local: data.verdict, humanApproval: 'not granted', mergeEligible: false },
  },
];
test('one request for 200 reuses, no request after rejection or unverified evidence', () => {
  assert.equal(requests(Array.from({ length: 200 }, () => pair).flat()).length, 1);
  assert.deepEqual(requests(pair.slice(0, 1)), []);
  assert.deepEqual(requests([...pair, { event: 'candidate_rejected', data }]), []);
  assert.deepEqual(requests([{ ...pair[0], data: { ...data, regression: true } }, pair[1]]), []);
});
for (const action of ['approve', 'reject'])
  test(action + ' binds to owner, message, channel, campaign and patch exactly once', () => {
    const db = openStore(':memory:');
    const list = requests(pair);
    const id = reserve(db, 'a', list[0], 'live', 'c');
    assert.ok(id);
    assert.equal(reserve(db, 'a', list[0], 'live', 'c'), null);
    db.prepare('UPDATE reviews SET message=? WHERE id=?').run('m', id);
    const ctx = {
      id,
      actor: 'owner',
      owner: 'owner',
      channel: 'c',
      message: 'm',
      campaign: 'a',
      mode: 'live',
      action,
    };
    for (const key of Object.keys(ctx))
      assert.equal(decide(db, { ...ctx, [key]: 'other' }, list), false);
    assert.equal(decide(db, ctx, []), false);
    assert.equal(decide(db, ctx, [{ ...list[0], patch: 'different' }]), false);
    assert.equal(decide(db, ctx, list), true);
    assert.equal(decide(db, ctx, list), false);
    assert.equal(db.prepare('SELECT decision FROM reviews').get().decision, action);
    db.close();
  });
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { phoneReviews } from '../dashboard/server/phone.ts';

test('dashboard keeps rehearsal status but excludes reviewer and channel identifiers', () => {
  const dir = mkdtempSync(join(realpathSync.native(tmpdir()), 'review-test-'));
  const db = openStore(join(dir, 'discord-reviews.sqlite'));
  try {
    const list = requests(pair);
    const id = reserve(db, 'a', list[0], 'demo', 'c');
    db.prepare('UPDATE reviews SET message=? WHERE id=?').run('m', id);
    assert.ok(
      decide(
        db,
        {
          id,
          actor: 'owner',
          owner: 'owner',
          channel: 'c',
          message: 'm',
          campaign: 'a',
          mode: 'demo',
          action: 'reject',
        },
        list,
      ),
    );
    const history = phoneReviews(dir, 'a');
    assert.equal(history.length, 1);
    assert.equal(history[0].mode, 'demo');
    assert.equal(history[0].decision, 'reject');
    assert.deepEqual(Object.keys(history[0]).sort(), ['decided', 'decision', 'mode', 'revision']);
    assert.deepEqual(phoneReviews(dir, 'other'), []);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
import { eligible, deliver, report } from './morning.mjs';
test('automatic handover excludes historical runs and smoke tests', () => {
  const state = { status: 'completed', updatedAt: '2026-12-23T01:00:00Z', targetMs: 25200000 };
  const now = Date.parse(state.updatedAt);
  assert.equal(eligible(state, now + 1), false);
  assert.equal(eligible({ ...state, status: 'running' }, now + 1), true);
  assert.equal(eligible({ ...state, targetMs: 600000 }, now - 1), false);
  assert.equal(eligible(state, now - 1), true);
});
test('delivery retries failures and prevents concurrent or repeated posts', async () => {
  const db = openStore(':memory:');
  let n = 0;
  const send = () =>
    deliver(db, 'channel', 'id', async () => {
      n++;
    });
  await assert.rejects(
    deliver(db, 'channel', 'id', async () => {
      throw Error('offline');
    }),
  );
  await Promise.all([send(), send()]);
  await send();
  assert.equal(n, 1);
  db.close();
});
test('interrupted runs explain what needs attention without raw incident text', () => {
  const s = {
    campaignId: 'run',
    startedAt: '2026-12-22T18:00:00Z',
    status: 'review',
    autonomousRuntimeMs: 60000,
    simulatedFinancialDiscrepancies: {},
    workflowsCompleted: 0,
    distinctDefects: 0,
    scenariosExecuted: 1,
    uniqueConfigurations: 1,
    newlyGeneratedRepairs: 0,
    reusedRepairs: 0,
    verifiedRepairs: 0,
    regressionChecks: 0,
    regressionTests: 0,
    rejectedProposals: 0,
    regressions: 0,
    integrationFailures: 1,
    inactivityGaps: 0,
    recoveryCount: 0,
    outstandingHumanDecisions: ['private'],
  };
  const message = report(s, ['private'], [{ decision: null }]);
  assert.match(message, /Incomplete/);
  assert.match(message, /1 pending/);
  assert.doesNotMatch(message, /private|undefined|NaN/);
  assert.ok(message.length < 1800);
});
import { conversation, questionFor } from './chat.mjs';
test('owner chat only in the configured channel, mention fallback', () => {
  const m = { author: { id: 'a' }, guildId: 'g', channelId: 'c', content: 'hello' };
  const read = (msg, plain = true) => questionFor(msg, 'a', 'c', 'g', 'b', plain);
  assert.equal(read(m), 'hello');
  assert.equal(read(m, false), '');
  assert.equal(read({ ...m, content: '<@b> hello' }, false), 'hello');
  for (const change of [
    { author: { id: 'z' } },
    { author: { bot: true, id: 'a' } },
    { channelId: 'wrong' },
    { guildId: 'wrong' },
    { webhookId: 'x' },
  ])
    assert.equal(read({ ...m, ...change }), '');
});
test('report typo, follow-ups, campaign isolation, model failure and read only actions', async () => {
  const calls = [];
  const ask = conversation(async (messages) => {
    calls.push(messages);
    return 'Answer';
  });
  const shift = { id: 'shift', text: 'recorded' };
  assert.equal(await ask('can i get the morning repot', shift), 'recorded');
  assert.match(await ask('approve this', shift), /read-only/);
  assert.equal(calls.length, 0);
  await ask('what broke?', shift);
  await ask('why?', shift);
  assert.equal(calls[1][1].content, 'what broke?');
  await ask('what changed?', { ...shift, id: 'new' });
  assert.equal(calls[2].length, 2);
  assert.match(
    await conversation(async () => {
      throw Error();
    })('what happened', shift),
    /recorded/,
  );
});
