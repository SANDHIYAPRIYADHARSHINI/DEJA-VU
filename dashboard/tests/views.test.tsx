import { handover, spokenDuration } from '../src/briefing.tsx';
import { expect, test } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { root } from '../../phase3/files.ts';
import { scenarios } from '../../verification/contract.ts';
import { create, ledger } from '../../phase3/campaign/storage.ts';
import { snapshot } from '../server/data.ts';
import { Overview, series } from '../src/overview.tsx';
import { Observatory, offsets, Replay, spans } from '../src/activity.tsx';
import { cases, Incidents, Lab } from '../src/investigation.tsx';
import { Gates, Report } from '../src/report.tsx';
import { duration, money } from '../src/common.tsx';

const go = () => {};
test('speech expands only the measured duration, from partial seconds to a full shift', () => {
  expect(spokenDuration(500)).toBe('500 milliseconds');
  expect(spokenDuration(12500)).toBe('12.5 seconds');
  expect(spokenDuration(744027)).toBe('12 minutes 24 seconds');
  expect(spokenDuration(25209979)).toBe('7 hours 0 minutes 09 seconds');
});
test('all seven views render incomplete evidence without manufacturing activity or approval', () => {
  const temp = mkdtempSync(join(tmpdir(), 'control-room-ui-'));
  try {
    const base = join(temp, 'campaigns');
    mkdirSync(base);
    const state = create(base, 10000);
    ledger(base, state).emit('campaign_started');
    const c = snapshot(temp, state.campaignId);
    for (const View of [Overview, Observatory, Incidents, Lab, Replay, Report, Gates]) {
      const output = renderToStaticMarkup(<View c={c} go={go} seq={1} />);
      expect(output).not.toMatch(/NaN|undefined|ACCEPTED_LOCALLY|₹29,000/);
    }
    expect(renderToStaticMarkup(<Lab c={c} go={go} seq={1} />)).toContain('No demonstration data');
    expect(renderToStaticMarkup(<Gates c={c} go={go} />)).toContain('Blocked');
    expect(handover(c).lines.join(' ')).not.toMatch(/duplicate bookings|Simulated payment discrepancy/);
    expect(handover(c).next).toContain('incident evidence');
    expect(money(null)).toBe('—');
    expect(money(0)).toBe('₹0');
    expect(duration(744027)).toBe('12m 24s');
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test('replay uses measured offsets and pairs only uninterrupted agent steps', () => {
  const temp = mkdtempSync(join(tmpdir(), 'control-room-time-'));
  try {
    const base = join(temp, 'campaigns');
    mkdirSync(base);
    const state = create(base, 10000);
    const log = ledger(base, state);
    const step = { agent: 'scout', step: 'scout' };
    log.emit('agent_started', step);
    log.emit('checkpoint', step);
    log.emit('agent_started', step);
    log.emit('checkpoint_recovery');
    log.emit('checkpoint', step);
    const c = snapshot(temp, state.campaignId);
    expect(spans(c.events).size).toBe(1);
    expect(offsets(c.events).at(-1)).toBe(Date.parse(c.events.at(-1)!.at) - Date.parse(c.events[0]!.at));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

const runs = join(root, 'runs');
const smoke = '7becbf77-abd5-499c-8e12-0b26f7601076';
test.skipIf(!existsSync(join(runs, 'campaigns', smoke)))(
  'private smoke: dashboard, ledger, replay and report agree',
  () => {
    const c = snapshot(runs, smoke);
    expect(c.stats).toMatchObject({
      workflows: 5,
      scenarios: 112,
      configs: 40,
      tests: 875,
      verified: 1,
      reused: 5,
      regressions: 0,
      failures: 0,
      gaps: 0,
      before: 2900000,
      after: 0,
      checks: 72,
      defects: 1,
    });
    expect(c.events).toHaveLength(319);
    expect(series(c.events).at(-1)).toMatchObject({ total: 112, checks: 72 });
    expect(cases(c).some((e) => e.scenario === 'SC-008')).toBe(true);
    expect(JSON.stringify(c)).not.toMatch(
      /proposalJson|rawResponse|checkpointState|modelSteps|customerId":"|\.sqlite|\.env|\.jsonl/,
    );
    const page = renderToStaticMarkup(<Overview c={c} go={go} />);
    expect(page).toContain('₹29,000');
    expect(page).toContain('₹0');
    const report = renderToStaticMarkup(<Report c={c} go={go} />);
    expect(report).toContain('Smoke test');
    expect(report).toContain('875');
    expect(report).toContain('Listen to briefing');
    expect(report).toContain('Copy team update');
    expect(handover(c).duplicate).toBe(true);
    expect(handover(c).lines.join(' ')).toContain('₹29,000 on the baseline, ₹0 on candidates');
    expect(handover(c).next).toContain('human approval');
    const tags = Array.from(report.matchAll(/<code>(SC-\d{3})<\/code>/g), (match) => match[1]);
    expect(tags).toEqual(scenarios);
    expect(report).not.toContain('overnight');
    const lab = renderToStaticMarkup(<Lab c={c} go={go} seq={1} />);
    if (c.falseFix) expect(lab).toContain('HTTP 201 instead of 409');
    const gates = renderToStaticMarkup(<Gates c={c} go={go} />);
    expect(gates).toContain('Accepted locally');
    expect(gates).toContain('Blocked');
  },
);
