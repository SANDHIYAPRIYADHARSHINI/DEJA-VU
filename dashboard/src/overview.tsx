import { useMemo, useState } from 'react';
import { DiscordShowcase } from './discord.tsx';
import {
  Activity,
  ArrowDownRight,
  ArrowRight,
  ChartNoAxesCombined,
  CircleCheck,
  Clock3,
  Fingerprint,
  GitBranch,
  Layers3,
  Play,
  ShieldCheck,
  TriangleAlert,
  Workflow,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  XAxis,
  YAxis,
  ReferenceLine,
  Tooltip,
} from 'recharts';
import type { Campaign, Entry } from '../server/data.ts';
import {
  agents,
  clock,
  duration,
  LinkButton,
  money,
  pad,
  PanelTitle,
  roles,
  runLabel,
  type View,
} from './common.tsx';

export function series(events: Entry[]) {
  let total = 0,
    checks = 0;
  return events
    .filter(
      (e) =>
        e.observation || ['campaign_started', 'workflow_completed', 'campaign_completed'].includes(e.kind),
    )
    .map((e) => {
      if (e.observation) {
        total++;
        if (e.agent === 'skeptic') checks++;
      }
      return { at: Date.parse(e.at), seq: e.seq, total, checks, run: e.run };
    });
}
function Timeline({ c, go }: View) {
  const [mode, setMode] = useState<'Time' | 'Sequence'>('Time');
  const points = useMemo(() => series(c.events), [c.events]);
  const key = mode === 'Time' ? 'at' : 'seq';
  const fmt = (n: number) => (key === 'at' ? clock(new Date(n).toISOString()) : `#${Math.round(n)}`);
  const first = points[0]?.[key] ?? 0;
  const last = points.at(-1)?.[key] ?? 1;
  const ticks = Array.from({ length: 5 }, (_, i) => first + ((last - first) * i) / 4);
  const stops = new Set(c.events.filter((e) => e.kind === 'workflow_completed').map((e) => e.seq));
  return (
    <section className="panel timeline">
      <PanelTitle icon={Activity} title="Execution timeline">
        <div className="segmented">
          {(['Time', 'Sequence'] as const).map((m) => (
            <button key={m} aria-pressed={m === mode} onClick={() => setMode(m)}>
              {m}
            </button>
          ))}
        </div>
      </PanelTitle>
      <div className="legend">
        <span>
          <i />
          All scenarios
        </span>
        <span>
          <i />
          Candidate checks
        </span>
        <small>Cumulative</small>
      </div>
      <div className="chart">
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <AreaChart
            data={points}
            margin={{ top: 12, right: 26, left: 0, bottom: 0 }}
            onClick={(state) => {
              const p = points[Number(state.activeTooltipIndex)];
              if (p) go('Evidence Replay', p.seq);
            }}
          >
            <defs>
              {['#35def6', '#927aff'].map((color, i) => (
                <linearGradient key={color} id={`fill${i}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={color} stopOpacity={0.32} />
                  <stop offset="100%" stopColor={color} stopOpacity={0.015} />
                </linearGradient>
              ))}
            </defs>
            <CartesianGrid vertical={false} strokeDasharray="3 5" stroke="#293747" />
            <XAxis
              dataKey={key}
              type="number"
              domain={['dataMin', 'dataMax']}
              ticks={last > first ? ticks : [first]}
              tickFormatter={fmt}
              tickLine={false}
              axisLine={false}
              tickMargin={9}
              minTickGap={22}
            />
            <YAxis width={40} tickLine={false} axisLine={false} tickMargin={11} allowDecimals={false} />
            {stops.size < 15 &&
              points
                .filter((p) => stops.has(p.seq))
                .map((p) => <ReferenceLine key={p.seq} x={p[key]} stroke="#52647c" strokeDasharray="3 5" />)}
            <Tooltip
              animationDuration={80}
              cursor={{ stroke: '#647d98' }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const p = payload[0]!.payload as (typeof points)[number];
                return (
                  <div className="tooltip">
                    <strong>
                      {clock(new Date(p.at).toISOString())} UTC · #{p.seq}
                    </strong>
                    <div className="cyan">{p.total} scenarios</div>
                    <div className="violet">{p.checks} candidate checks</div>Click to replay
                  </div>
                );
              }}
            />
            <Area
              type="stepAfter"
              dataKey="total"
              stroke="#35def6"
              strokeWidth={2.4}
              fill="url(#fill0)"
              isAnimationActive={false}
            />
            <Area
              type="stepAfter"
              dataKey="checks"
              stroke="#a18bff"
              strokeWidth={2}
              fill="url(#fill1)"
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <div className="panel-foot">
        <span>
          {mode === 'Time' ? 'UTC' : 'Event order'} · {c.sequence.toLocaleString()} events
        </span>
        <button className="link" onClick={() => go('Evidence Replay')}>
          <Play size={13} />
          Replay evidence
        </button>
      </div>
    </section>
  );
}
export function Impact({ c }: { c: Campaign }) {
  const { before, after } = c.stats;
  const max = Math.max(before ?? 0, after ?? 0, 1);
  const change = before && after !== null ? ((before - after) / before) * 100 : null;
  return (
    <section className="panel impact">
      <PanelTitle icon={ChartNoAxesCombined} title="Financial impact">
        <small className="sim">Simulated</small>
      </PanelTitle>
      <p>Net payment discrepancy</p>
      {([before, after] as const).map((value, i) => (
        <div key={i} className="amount">
          <div>
            <span>{i ? 'After · Candidate' : 'Before · Baseline'}</span>
            <strong className={i ? 'green' : 'red'}>{money(value)}</strong>
          </div>
          <div className="track">
            <div
              className={i ? 'green' : 'red'}
              style={{ width: `${((value ?? 0) / max) * 100}%`, minWidth: value === null ? 0 : 3 }}
            />
          </div>
        </div>
      ))}
      <div className="impact-note">
        {change !== null ? (
          <b className={change >= 0 ? 'green' : 'red'}>
            <ArrowDownRight size={18} style={{ transform: change < 0 ? 'rotate(-90deg)' : undefined }} />
            {Math.abs(+change.toFixed(1))}% {change === 0 ? 'change' : change > 0 ? 'reduction' : 'increase'}
          </b>
        ) : (
          <b>Comparison unavailable</b>
        )}
        <p>Across test fixtures, not real transactions.</p>
      </div>
    </section>
  );
}
export function Overview({ c, go }: View) {
  const s = c.stats;
  const metrics = [
    {
      icon: Clock3,
      name: 'Autonomous runtime',
      value: duration(s.runtime),
      sub: `${duration(c.target)} target`,
      color: 'cyan',
    },
    { icon: Workflow, name: 'Workflows', value: s.workflows, sub: 'Completed', color: 'violet' },
    {
      icon: Layers3,
      name: 'Scenarios',
      value: s.scenarios,
      sub: `${s.configs} unique configs`,
      color: 'cyan',
    },
    {
      icon: TriangleAlert,
      name: 'Distinct defects',
      value: s.defects,
      sub: `${s.regressions} regressions`,
      color: 'red',
    },
    {
      icon: ShieldCheck,
      name: 'Verified repairs',
      value: s.verified,
      sub: `${s.reused} repair ${s.reused === 1 ? 'reuse' : 'reuses'}`,
      color: 'green',
    },
  ];
  return (
    <div className="stack">
      <section className="panel intro">
        <div>
          <small>
            DÉJÀ VU <span>/</span> {runLabel(c)}
          </small>
          <h2>You went to sleep. Your reliability team didn't.</h2>
          <p>
            Four agents choose risks, reproduce failures, find or propose repairs and verify them
            independently. You decide what ships.
          </p>
        </div>
        <div className="intro-track">
          <small>Recorded runtime</small>
          <strong>{duration(s.runtime)}</strong>
          <LinkButton onClick={() => go('Evidence Replay')}>Watch the investigation</LinkButton>
        </div>
      </section>
      <div className="metrics panel">
        {metrics.map(({ icon: Icon, name, value, sub, color }) => (
          <div key={name}>
            <span>
              <Icon size={16} className={color} />
              {name}
            </span>
            <strong>{value}</strong>
            <p>{sub}</p>
          </div>
        ))}
      </div>
      <div className="split">
        <Timeline c={c} go={go} />
        <Impact c={c} />
      </div>
      <section className="panel">
        <PanelTitle icon={GitBranch} title="Agent pipeline">
          <LinkButton onClick={() => go('Agent Observatory')}>Observatory</LinkButton>
        </PanelTitle>
        <div className="flow">
          {agents.map((key, i) => {
            const { icon: Icon, name } = roles[key];
            const value = c.events.filter((e) => e.agent === key && e.kind === 'checkpoint').length;
            return (
              <button key={key} className={`agent ${key}`} onClick={() => go('Agent Observatory', i + 1)}>
                <div className="glyph">
                  <Icon />
                </div>
                <div>
                  <strong>{name}</strong>
                  <p>{value} checkpoints</p>
                </div>
                {i < 3 && <ArrowRight className="flow-arrow" size={17} />}
              </button>
            );
          })}
        </div>
      </section>
      <div className="strip panel">
        {[
          ['Regression tests', s.tests],
          ['Rejected proposals', s.rejected],
          ['Integration failures', s.failures],
          ['Inactivity gaps', s.gaps],
        ].map(([name, n], i) => (
          <div key={name}>
            <span>
              {i === 0 ? (
                <CircleCheck size={15} />
              ) : i === 1 ? (
                <Fingerprint size={15} />
              ) : (
                <Activity size={15} />
              )}
              {name}
            </span>
            <b>{n}</b>
          </div>
        ))}
      </div>
      <DiscordShowcase c={c} />
      <div className="line">
        <h2>Workflow history</h2>
        <small>Recorded · UTC</small>
      </div>
      <div className="panel rows">
        {c.events
          .filter((e) => e.kind === 'workflow_completed')
          .map((e, i) => (
            <button key={e.seq} onClick={() => go('Evidence Replay', e.seq)}>
              <code>WF {pad(i + 1)}</code>
              <span>{e.run.slice(0, 8)}</span>
              <span className="green">Completed</span>
              <code>{clock(e.at)}</code>
              <Play size={14} />
            </button>
          ))}
        {!s.workflows && <p>No workflow has completed yet.</p>}
      </div>
    </div>
  );
}
