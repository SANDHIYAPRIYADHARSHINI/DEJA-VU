import { expect, test, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { create, ledger } from '../../phase3/campaign/storage.ts';
import { digest, root } from '../../phase3/files.ts';
import { snapshot, type Campaign } from '../server/data.ts';
import { publicRecording, validateRecording } from '../server/public.ts';
import { submission } from '../server/submission.ts';
import { DatabaseSync } from 'node:sqlite';
import { deliveries, phoneReviews, rehearsal } from '../server/phone.ts';
import { DiscordShowcase } from '../src/discord.tsx';
import { loadRecording } from '../src/recording.ts';
import { Observatory, Replay, nextMarker } from '../src/activity.tsx';
import { Gates, Report, groupChecks } from '../src/report.tsx';
import { Incidents, Lab } from '../src/investigation.tsx';
import { Overview } from '../src/overview.tsx';
import { runLabel } from '../src/common.tsx';

function example() {
  const runs = mkdtempSync(join(tmpdir(), 'control-room-export-'));
  try {
    const base = join(runs, 'campaigns');
    mkdirSync(base);
    const state = create(base, 600000);
    const log = ledger(base, state);
    const secret = 'not-for-publication';
    log.emit('campaign_started', { prompt: secret });
    log.emit('agent_started', { agent: 'scout', step: 'scout', env: secret });
    log.emit('checkpoint', { agent: 'scout', step: 'scout', privateLog: secret });
    log.emit('agent_started', { agent: 'echo', step: 'echo', output: secret });
    log.emit('checkpoint_recovery');
    log.emit('agent_started', { agent: 'mender', step: secret });
    log.emit('quality_gate', { framework: { gate: 'unknown', limitation: secret } });
    log.emit('human_review', { reason: secret });
    expect(() => publicRecording(snapshot(runs, state.campaignId))).toThrow();
    log.emit('campaign_stopped', {}, 'offline', { status: 'stopped' });
    const c = snapshot(runs, state.campaignId);
    c.diffs[digest('secret')] = [secret];
    return c;
  } finally {
    rmSync(runs, { recursive: true, force: true });
  }
}

test('public allowlist strips code, unknown private data and free text; rejects new nested fields and unsafe strings', () => {
  const c = example();
  const projected = publicRecording(c);
  expect(projected.diffs).toEqual({});
  expect(JSON.stringify(projected)).not.toContain('not-for-publication');
  for (const injection of [
    { rawPrompt: 'private' },
    { reason: 'C:\\private\\secret' },
    { step: 'private' },
    { framework: { revision: 'a'.repeat(40), analysis: 'secret-token', status: 'passed' } },
  ]) {
    const modified = structuredClone(projected);
    Object.assign(modified.events[2]!, injection);
    expect(() => validateRecording(modified)).toThrow();
  }
  expect(() => validateRecording(c)).toThrow();
  expect(() => validateRecording({ ...projected, sequence: 1 })).toThrow();
  expect(() => validateRecording({ ...projected, status: 'running' })).toThrow();
});

test('integration stays separate, strips no unknown fields silently and never converts Discord into release approval', () => {
  const original = example();
  const at = new Date(Date.parse(original.updated) + 1000).toISOString();
  const revision = 'a'.repeat(40);
  const verification: NonNullable<Campaign['verification']> = {
    id: crypto.randomUUID(),
    started: at,
    updated: at,
    base: 'b'.repeat(40),
    incident: `INC-${'a'.repeat(16)}`,
    violations: 4,
    scoutModel: false,
    state: 'review',
    missing: ['Release approval'],
    approved: null,
    rounds: [
      {
        source: crypto.randomUUID(),
        origin: 'reused',
        finished: at,
        proposal: 'proposed',
        patch: digest('patch'),
        response: digest('response'),
        local: 'ACCEPTED_LOCALLY',
        scenarios: 8,
        tests: 4,
        regression: true,
        typecheck: true,
        revision,
        remote: 'passed',
        pullRequest: '12',
        analyzed: at,
        analysis: null,
        observed: revision,
        findings: 0,
        checked: at,
      },
    ],
  };
  const c = publicRecording(original, undefined, verification);
  expect(c.stats).toEqual(original.stats);
  expect(c.sequence).toBe(original.sequence);
  const gates = renderToStaticMarkup(<Gates c={c} go={() => {}} />);
  for (const text of [
    'Reused Tirion repair',
    'Release blocked',
    'pullRequest=12',
    revision,
    'Analysis ID not returned',
  ])
    expect(gates).toContain(text);
  const report = renderToStaticMarkup(<Report c={c} go={() => {}} />);
  expect(report).toContain('Post-campaign integration verification');
  expect(report).toContain('Send to Discord');
  for (const change of [
    { rawResponse: 'private' },
    { analysis: 'private-token' },
    { observed: 'c'.repeat(40) },
    { regression: false },
    { pullRequest: null },
  ]) {
    const rounds = [{ ...verification.rounds[0], ...change }];
    expect(() => validateRecording({ ...c, verification: { ...verification, rounds } })).toThrow();
  }
  expect(() =>
    validateRecording({ ...c, verification: { ...verification, state: 'eligible', missing: [] } }),
  ).toThrow();
  const fresh = {
    ...verification,
    id: crypto.randomUUID(),
    state: 'exhausted' as const,
    rounds: verification.rounds.map((r) => ({
      ...r,
      origin: 'fresh' as const,
      source: null,
      local: 'REJECTED' as const,
      scenarios: 7,
      regression: false,
      revision: null,
      observed: null,
      remote: null,
      analyzed: null,
      pullRequest: null,
      checked: null,
    })),
  };
  const combined = publicRecording(original, undefined, { ...fresh, comparison: verification });
  const both = renderToStaticMarkup(<Gates c={combined} go={() => {}} />);
  expect(both).toContain('Separate fresh Tirion run');
  expect(both).toContain('PR #12 gate');
  expect(both).toContain('7/8 scenarios');
  expect(() =>
    publicRecording(original, undefined, { ...fresh, comparison: { ...verification, base: 'd'.repeat(40) } }),
  ).toThrow();
});

test('submission preserves timestamps and recovery boundaries, derives handoffs only within uninterrupted workflows and hashes each line', () => {
  const c = publicRecording(example());
  expect(c.events[3]?.handoffFrom).toBe('scout');
  expect(c.events[5]?.handoffFrom).toBeNull();
  const text = submission(c);
  expect(text).not.toMatch(/not-for-publication|diffs|privateLog|rawPrompt|customerId|reproduce/);
  const lines = text
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  expect(lines.length).toBe(c.sequence + 2);
  let previous = '';
  for (const { hash, ...entry } of lines) {
    expect(entry.previous).toBe(previous);
    expect(hash).toBe(digest(JSON.stringify(entry)));
    previous = hash;
  }
  expect(lines[0]).toMatchObject({ timestamp: c.started, sourceHead: c.head });
  expect(lines[4]).toMatchObject({
    timestamp: c.events[3]?.at,
    sequence: 4,
    handoffFrom: 'scout',
    agent: 'echo',
  });
  expect(lines.at(-1)).toMatchObject({
    finishedUtc: c.updated,
    recoveries: 1,
    checkpoints: 1,
    outstandingHumanDecisions: [
      'Review failed or unavailable framework analysis',
      'Review the local workflow receipt',
    ],
    mergeEligible: false,
  });
});

test('static loader fetches the selected artifact once and never falls back to the local API', async () => {
  const c = publicRecording(example());
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json(c))
    .mockResolvedValueOnce(new Response(null, { status: 404 }));
  const signal = new AbortController().signal;
  expect(await loadRecording(signal, request)).toEqual(c);
  expect(request).toHaveBeenCalledExactlyOnceWith(
    './evidence.json',
    expect.objectContaining({ credentials: 'omit', mode: 'same-origin' }),
  );
  await expect(loadRecording(signal, request)).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(2);
  expect(nextMarker(c.events, 1, 'verdict')).toBeUndefined();
  expect(nextMarker(c.events, 1, 'incident')).toBeUndefined();
});

test('a long target alone, recovery or gaps never imply a completed night crossing', () => {
  const c = example();
  const crossing: Campaign = {
    ...c,
    target: 25200000,
    started: '2026-12-22T22:00:00.000Z',
    updated: '2026-12-23T05:10:00.000Z',
    status: 'completed',
  };
  expect(runLabel(crossing)).toBe('Campaign');
  crossing.stats.runtime = 25200000;
  crossing.stats.workflows = 16;
  expect(runLabel(crossing)).toBe('Campaign');
  crossing.stats.recoveries = 0;
  crossing.stats.gaps = 1;
  expect(runLabel(crossing)).toBe('Campaign');
  crossing.stats.gaps = 0;
  expect(runLabel(crossing)).toBe('Overnight · UTC');
});

test('local delivery and review receipts are private; rehearsal requires a matching later demo approval', () => {
  const temp = mkdtempSync(join(tmpdir(), 'discord-projection-'));
  const db = new DatabaseSync(join(temp, 'discord-reviews.sqlite'));
  try {
    const base: Campaign = example();
    const revision = digest('candidate');
    const decided = new Date(Date.parse(base.updated) + 1000).toISOString();
    const c: Campaign = {
      ...base,
      status: 'completed',
      events: [
        {
          ...base.events[0]!,
          repair: {
            fingerprint: 'incident',
            revision,
            patch: digest('patch'),
            verdict: 'ACCEPTED_LOCALLY',
            passed: true,
            typecheck: true,
            regression: false,
          } as NonNullable<Campaign['events'][number]['repair']>,
        },
      ],
    };
    db.exec(`CREATE TABLE reviews(campaign,incident,revision,patch,decision,decided,mode,message,reviewer);
      CREATE TABLE dispatch(campaign,mode,kind,delivered,channel)`);
    db.prepare('INSERT INTO reviews VALUES(?,?,?,?,?,?,?,?,?)').run(
      c.id,
      'incident',
      revision,
      digest('patch'),
      'approve',
      decided,
      'live',
      'private-message',
      'private-reviewer',
    );
    db.prepare('INSERT INTO dispatch VALUES(?,?,?,?,?)').run(
      c.id,
      'live',
      'report',
      decided,
      'private-channel',
    );
    expect(rehearsal(temp, c)).toBeUndefined();
    db.exec("UPDATE reviews SET mode='demo'");
    expect(rehearsal(temp, c)).toEqual({ revision, decided });
    db.exec("UPDATE reviews SET patch='superseded'");
    expect(rehearsal(temp, c)).toBeUndefined();
    base.deliveries = deliveries(temp, c.id);
    base.phoneReviews = phoneReviews(temp, c.id);
    expect(base.deliveries).toEqual([{ mode: 'live', kind: 'report', delivered: decided }]);
    const html = renderToStaticMarkup(<Report c={base} go={() => {}} />);
    expect(html).toContain('Morning Report delivered');
    expect(html).not.toContain('private-');
    expect(JSON.stringify(publicRecording(base))).not.toMatch(/phoneReviews|deliveries|private-/);
  } finally {
    db.close();
    rmSync(temp, { recursive: true, force: true });
  }
});

const smoke = '7becbf77-abd5-499c-8e12-0b26f7601076';
const runs = join(root, 'runs');
test.skipIf(!existsSync(join(runs, 'campaigns', smoke)))(
  'real smoke export preserves all seven views, every review, jump targets and SC-008 evidence',
  async () => {
    const local = snapshot(runs, smoke);
    const verified = local.events.findLast((e) => e.repair)?.repair;
    const decision = {
      revision: verified!.revision!,
      decided: new Date(Date.parse(local.updated) + 1000).toISOString(),
    };
    expect(() => publicRecording(local, { ...decision, decided: local.updated })).toThrow();
    expect(() => publicRecording(local, { ...decision, revision: digest('unrelated') })).toThrow();
    const preview = publicRecording(local, decision);
    expect(() =>
      validateRecording({ ...preview, rehearsal: { ...decision, reviewer: 'private' } }),
    ).toThrow();
    const showcase = renderToStaticMarkup(<DiscordShowcase c={preview} />);
    expect(showcase).toContain('Rehearsal · Approved for review');
    expect(showcase).not.toMatch(/<button|<form|href=/);
    const demo = await loadRecording(new AbortController().signal, async () =>
      Response.json(publicRecording(local)),
    );
    expect(demo.stats).toEqual(local.stats);
    expect(demo.decisions).toEqual(['Candidate needs exact-commit remote analysis and human approval']);
    expect(demo.diffs).toEqual({});
    expect(demo.events.filter((e) => e.handoffFrom)).toHaveLength(15);
    expect(nextMarker(demo.events, 1, 'incident')).toBe(44);
    expect(nextMarker(demo.events, 44, 'verdict')).toBe(59);
    expect(nextMarker(demo.events, 315, 'verdict')).toBe(59);
    expect(groupChecks(demo)).toHaveLength(1);
    expect(groupChecks(demo)[0]?.[1]).toHaveLength(5);
    if (
      existsSync(join(runs, 'autonomous', 'adccf3cc-e643-43ef-aee8-a4ce1184177d', 'verdicts.json')) &&
      existsSync(join(runs, 'autonomous', '8b814f47-a0a9-4152-975b-d2615218c69a', 'verdicts.json'))
    ) {
      expect(demo.falseFix).toMatchObject({ status: 201, accepted: { status: 409, tests: 130 } });
    }
    const tainted = structuredClone(demo);
    tainted.events.find((e) => e.observation)!.observation!.reproduce = 'private';
    expect(() => validateRecording(tainted)).toThrow();
    for (const c of [local, demo]) {
      for (const View of [Overview, Observatory, Incidents, Lab, Replay, Report, Gates]) {
        const html = renderToStaticMarkup(<View c={c} go={() => {}} seq={1} />);
        expect(html.length).toBeGreaterThan(200);
        // The validated local code insertion can legitimately contain `return undefined`.
        if (c === demo) expect(html).not.toContain('<pre>');
        const prose = html.replace(/<pre>[^]*?<\/pre>/g, '');
        expect(prose.match(/\b(?:NaN|undefined|overnight)\b/i)?.[0], View.name).toBeUndefined();
      }
    }
  },
);
