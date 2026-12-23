import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ApplicationFlagsBitField, GatewayIntentBits, ChannelType } from 'discord.js';
import { create, ledger } from '../phase3/campaign/storage.ts';
import { gateway, handoff, privateChannel, recordClick } from './bridge.mjs';
import { openStore, requests } from './review.mjs';
import { discover } from './morning.mjs';
import { notify } from './dispatch.mjs';

const ctx = { channel: 'private', campaign: 'shift', mode: 'live', owner: 'owner', guild: 'guild' };
const candidate = {
  fingerprint: 'INC-1234567890abcdef',
  candidateRevision: 'sha256:' + 'a'.repeat(64),
  patchDigest: 'sha256:' + 'b'.repeat(64),
  regressions: { tests: 175, failedTests: 0, passed: true, typecheck: true },
  verdict: 'ACCEPTED_LOCALLY',
};
const history = [
  { event: 'verification_passed', data: candidate, runId: 'one' },
  {
    event: 'candidate_quality_gate',
    runId: 'one',
    data: {
      ...candidate,
      local: candidate.verdict,
      mergeEligible: false,
      humanApproval: 'not granted',
      remote: 'unknown',
    },
  },
];
const [item] = requests(history);
const card = (r, id) => ({ content: 'card ' + id });
const shift = {
  state: { status: 'completed' },
  requests: [item],
  issues: [],
  summary: () => ({
    campaignId: 'shift',
    startedAt: '2026-12-23T00:00:00Z',
    status: 'completed',
    autonomousRuntimeMs: 21600000,
    workflowsCompleted: 1,
    scenariosExecuted: 8,
    uniqueConfigurations: 8,
    regressionTests: 175,
    verifiedRepairs: 1,
    distinctDefects: 1,
    reusedRepairs: 1,
    newlyGeneratedRepairs: 0,
    regressions: 0,
    integrationFailures: 0,
    recoveryCount: 0,
    inactivityGaps: 0,
    rejectedProposals: 0,
  }),
};
function temporary(t) {
  const dir = mkdtempSync(join(tmpdir(), 'discord-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('privileged intent is optional and private-channel access fails closed', () => {
  assert.deepEqual(gateway(true, 0).intents, [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages]);
  for (const flag of ['GatewayMessageContent', 'GatewayMessageContentLimited']) {
    const options = gateway(true, ApplicationFlagsBitField.Flags[flag]);
    assert.equal(options.plain, true);
    assert.ok(options.intents.includes(GatewayIntentBits.MessageContent));
  }
  const guild = { id: ctx.guild, roles: { everyone: 'public' } };
  const channel = {
    type: ChannelType.GuildText,
    guildId: ctx.guild,
    permissionsFor: (id) => ({ has: () => id === 'bot' }),
  };
  assert.ok(privateChannel(channel, guild, 'bot'));
  assert.ok(!privateChannel({ ...channel, permissionsFor: () => ({ has: () => true }) }, guild, 'bot'));
  assert.ok(!privateChannel({ ...channel, permissionsFor: () => null }, guild, 'bot'));
});

test('only current evidence with successful Skeptic and a pending candidate gate is actionable', () => {
  for (const event of [
    'repair_attempt',
    'generation_started',
    'repair_reused',
    'candidate_rejected',
    'integration_failure',
  ])
    assert.deepEqual(requests([...history, { event, data: candidate }]), []);
  assert.deepEqual(requests([history[0], { ...history[1], runId: 'other' }]), []);
  for (const change of [{ tests: 0 }, { failedTests: 1 }, { typecheck: false }])
    assert.deepEqual(
      requests([
        { ...history[0], data: { ...candidate, regressions: { ...candidate.regressions, ...change } } },
        history[1],
      ]),
      [],
    );
});

test('stable retry nonce; handover still arrives on a failed card, then no duplicate after restart', async (t) => {
  const file = join(temporary(t), 'test.sqlite');
  let db = openStore(file);
  const calls = [];
  const send = async (payload) => {
    calls.push(payload);
    if (calls.length === 1) throw new Error('timeout');
    return { id: 'sent' };
  };
  await assert.rejects(handoff(db, ctx, shift, send, card));
  assert.match(calls[1].content, /delivery incomplete/);
  db.close();
  db = openStore(file);
  try {
    await handoff(db, ctx, shift, send, card);
    await handoff(db, ctx, shift, send, card);
    assert.equal(calls.length, 3);
    assert.deepEqual(calls[0], calls[2]);
    assert.equal(calls[0].enforceNonce, true);
    assert.notEqual(calls[0].nonce, calls[1].nonce);
    await handoff(db, { ...ctx, mode: 'demo' }, shift, send, card);
    assert.equal(calls.length, 5);
    assert.match(calls.at(-1).content, /REHEARSAL/);
    assert.ok(
      db
        .prepare('SELECT delivered FROM dispatch')
        .all()
        .every((r) => Number.isFinite(Date.parse(r.delivered))),
    );
  } finally {
    db.close();
  }
});

test('owner button persists once across reopening, rejects changed evidence, guild and superseded cards', async (t) => {
  const file = join(temporary(t), 'test.sqlite');
  const db = openStore(file);
  const send = async () => ({ id: 'message' });
  await Promise.all([notify(db, ctx, item, send), notify(db, ctx, item, send)]);
  const { id } = db.prepare('SELECT id FROM reviews').get();
  const i = {
    user: { id: 'owner' },
    message: { id: 'message' },
    guildId: ctx.guild,
    channelId: ctx.channel,
    customId: `dv:approve:${id}`,
  };
  for (const altered of [
    { guildId: 'other' },
    { user: { id: 'other' } },
    { customId: i.customId + ':extra' },
  ])
    assert.equal(
      recordClick(db, { ...i, ...altered }, ctx, () => shift),
      false,
    );
  assert.equal(
    recordClick(db, i, ctx, () => ({ ...shift, requests: [] })),
    false,
  );
  assert.equal(
    recordClick(db, i, ctx, () => shift),
    true,
  );
  db.close();
  const reopened = openStore(file);
  try {
    assert.equal(
      recordClick(reopened, i, ctx, () => shift),
      false,
    );
    const row = reopened.prepare('SELECT decision,decided FROM reviews').get();
    assert.equal(row.decision, 'approve');
    assert.ok(Number.isFinite(Date.parse(row.decided)));
    await notify(reopened, { ...ctx, campaign: 'next' }, item, send);
    const pending = reopened.prepare('SELECT id FROM reviews WHERE campaign=?').get('next');
    await notify(reopened, { ...ctx, campaign: 'latest' }, { ...item, revision: 'different' }, send);
    assert.equal(
      recordClick(
        reopened,
        { ...i, customId: `dv:approve:${pending.id}` },
        { ...ctx, campaign: null },
        () => shift,
      ),
      false,
    );
  } finally {
    reopened.close();
  }
});

test('auto discovery notices running, closed and interrupted shifts but excludes historical closures, smoke and delivered reports', async (t) => {
  const base = temporary(t);
  const db = openStore(':memory:');
  const active = create(base, 21600000);
  const log = ledger(base, active);
  log.emit('campaign_started');
  create(base, 600000);
  const scan = () => discover(db, ctx.channel, 0, base);
  assert.deepEqual(scan(), [active.campaignId]);
  log.emit('human_review', { reason: 'interrupted' }, 'offline', { status: 'review' });
  assert.deepEqual(scan(), [active.campaignId]);
  await handoff(
    db,
    { ...ctx, campaign: active.campaignId },
    { ...shift, state: active, requests: [], summary: () => ({ ...shift.summary(), status: 'review' }) },
    async (p) => assert.match(p.content, /Incomplete/),
    card,
  );
  assert.deepEqual(scan(), []);
  assert.deepEqual(discover(db, 'fresh', Date.now() + 1, base), []);
  db.close();
});
