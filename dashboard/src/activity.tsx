import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  History,
  Pause,
  Play,
  Workflow,
} from 'lucide-react';
import type { Entry } from '../server/data.ts';
import {
  agents,
  Badge,
  clock,
  CopyValue,
  duration,
  eventTitle,
  label,
  LinkButton,
  PanelTitle,
  roles,
  type View,
} from './common.tsx';

type Props = View & { seq: number };
function AgentRail({ active, select }: { active: Entry['agent']; select?: (index: number) => void }) {
  return (
    <div className="flow selector">
      {agents.map((key, i) => {
        const { name, icon: Icon } = roles[key];
        return (
          <button
            key={key}
            className={`agent ${key}`}
            aria-pressed={active === key}
            disabled={!select}
            onClick={() => select?.(i)}
          >
            <div className="glyph">
              <Icon />
            </div>
            <span className="stage">
              <strong>{name}</strong>
              <small>{['Choose risks', 'Reproduce', 'Find a repair', 'Verify'][i]}</small>
            </span>
            {i < 3 && <ArrowRight size={15} className="flow-arrow" />}
          </button>
        );
      })}
    </div>
  );
}
function ListItem({ e, click, selected }: { e: Entry; click: () => void; selected?: boolean }) {
  const outcome = e.observation?.outcome ?? e.repair?.verdict;
  return (
    <button aria-current={selected} onClick={click}>
      <code>#{e.seq}</code>
      <code>{clock(e.at)}</code>
      <span className={e.agent ?? 'muted'}>{e.agent ? roles[e.agent].name : 'Omega'}</span>
      <span>
        {eventTitle(e)}
        {e.reason && ` · ${e.reason}`}
      </span>
      {outcome && <Badge value={outcome} />}
      <ChevronRight size={14} />
    </button>
  );
}
export function spans(events: Entry[]) {
  const started = new Map<string, Entry>();
  const intervals = new Map<number, number>();
  for (const e of events) {
    if (e.kind === 'checkpoint_recovery' || e.gap) started.clear();
    if (!e.agent || !e.step) continue;
    const key = `${e.run}:${e.step}`;
    if (e.kind === 'agent_started') started.set(key, e);
    if (e.kind === 'checkpoint') {
      const start = started.get(key);
      if (start && e.at >= start.at) intervals.set(e.seq, Date.parse(e.at) - Date.parse(start.at));
      started.delete(key);
    }
  }
  return intervals;
}
export function Observatory({ c, go, seq }: Props) {
  const [index, setIndex] = useState(agents[seq - 1] ? seq - 1 : 0);
  const key = agents[index]!;
  const role = roles[key];
  const events = c.events.filter((e) => e.agent === key);
  const timings = spans(c.events.filter((e) => e.agent === key || e.kind === 'checkpoint_recovery' || e.gap));
  const checkpoints = events.filter((e) => e.kind === 'checkpoint');
  const ms = [...timings.values()].reduce((a, b) => a + b, 0);
  const [limit, setLimit] = useState(40);
  const transfers = c.events.filter((e) => e.handoffFrom && (e.agent === key || e.handoffFrom === key));
  const recoveries = c.events.filter((e) => e.kind === 'checkpoint_recovery');
  return (
    <div className="stack">
      <section className="panel">
        <PanelTitle icon={Workflow} title="Omega orchestration">
          <small>Recorded activity</small>
        </PanelTitle>
        <AgentRail
          active={key}
          select={(i) => {
            setIndex(i);
            setLimit(40);
          }}
        />
        <p className="panel-foot">
          {c.stats.checkpoints} durable checkpoints · {c.stats.recoveries} checkpoint recoveries ·{' '}
          {c.stats.workflows} completed workflows
        </p>
      </section>
      <section className={`panel contribution ${key}`} key={key}>
        <div className="line">
          <h2 className="accent">
            <role.icon />
            {role.name} · {role.role}
          </h2>
          <LinkButton onClick={() => go('Evidence Replay', events[0]?.seq)}>Replay sequence</LinkButton>
        </div>
        <p>{role.description}</p>
        {transfers.length > 0 && (
          <div className="handoffs">
            <small>Recorded handoffs · {transfers.length}</small>
            <div>
              {transfers.slice(0, 6).map((e) => (
                <button className="secondary" key={e.seq} onClick={() => go('Evidence Replay', e.seq)}>
                  <code>#{e.seq}</code>
                  {roles[e.handoffFrom!].name}
                  <ArrowRight size={13} />
                  {roles[e.agent!].name}
                </button>
              ))}
            </div>
            {transfers.length > 6 && <p>First six shown. Select any recorded start below to inspect it.</p>}
          </div>
        )}
        {recoveries.length > 0 && (
          <LinkButton onClick={() => go('Evidence Replay', recoveries[0]!.seq)}>
            Inspect first recovery
          </LinkButton>
        )}
        <div className="facts">
          <div>
            <small>Recorded events</small>
            <b>{events.length}</b>
          </div>
          <div>
            <small>Checkpoints</small>
            <b>{checkpoints.length}</b>
          </div>
          <div>
            <small>Paired step time</small>
            <b>{timings.size ? duration(ms) : '—'}</b>
          </div>
          <div>
            <small>
              {key === 'scout'
                ? 'Model completions'
                : key === 'echo'
                  ? 'Violations'
                  : key === 'mender'
                    ? 'Reuses'
                    : 'Local passes'}
            </small>
            <b>
              {
                events.filter((e) =>
                  key === 'echo'
                    ? e.observation?.outcome === 'violation'
                    : e.kind ===
                      (
                        {
                          scout: 'model_completed',
                          mender: 'repair_reused',
                          skeptic: 'verification_passed',
                        } as const
                      )[key],
                ).length
              }
            </b>
          </div>
        </div>
        <p>
          Time spans {timings.size} matched starts and checkpoints. It includes any waiting within those
          steps.
        </p>
      </section>
      <div className="line">
        <h2>Recorded sequence</h2>
        <small>UTC · {role.name}</small>
      </div>
      <div className="rows panel">
        {events.slice(0, limit).map((e) => (
          <ListItem key={e.seq} e={e} click={() => go('Evidence Replay', e.seq)} />
        ))}
        {!events.length && <p>No activity recorded for this agent.</p>}
      </div>
      {events.length > limit && (
        <button className="secondary" onClick={() => setLimit(limit + 40)}>
          Show more events
        </button>
      )}
    </div>
  );
}

export function offsets(events: Entry[]) {
  let ms = 0;
  return events.map((e, i) => {
    if (i) ms += Math.max(0, Date.parse(e.at) - Date.parse(events[i - 1]!.at));
    return ms;
  });
}
export function describe(e: Entry) {
  if (e.handoffFrom && e.agent)
    return `${roles[e.handoffFrom].name} → ${roles[e.agent].name}. ${roles[e.agent].description}`;
  if (e.observation)
    return `${e.agent === 'skeptic' ? 'Candidate' : 'Baseline'} ledger checked against the contract. ${e.observation.violations.length ? 'The observed state or response violated a rule.' : 'See the recorded outcome below.'}`;
  if (e.repair) return e.repair.reasons.join(' · ') || `Skeptic recorded ${label(e.repair.verdict)}.`;
  const descriptions: Partial<Record<Entry['kind'], string>> = {
    campaign_started: 'Omega opened the campaign and recorded its time budget.',
    incident: `Related violations were grouped under ${e.fingerprint ?? 'an incident'}. ${e.incidentScenarios.filter(Boolean).join(' · ')}`,
    agent_started: 'A workflow activity began. Its checkpoint is recorded separately.',
    agent_decision: 'The agent recorded its next investigation or grouped findings.',
    checkpoint: 'Omega saved a completed step for durable recovery.',
    checkpoint_recovery: 'The driver reopened the campaign from its last saved state.',
    workflow_completed: 'The investigation reached a workflow boundary.',
    repair_reused: 'Mender selected an existing candidate for independent retesting.',
    human_review: 'A decision was left to a human. No approval was granted.',
    campaign_completed: 'The campaign closed at a workflow boundary.',
    scenario_selected: 'Echo selected the next isolated booking experiment.',
    quality_gate: 'This observation concerns the framework, not the repair.',
    candidate_quality_gate: 'Remote verification and human review are separate from local acceptance.',
    integration_failure: 'An integration did not complete successfully. No success is inferred.',
  };
  return descriptions[e.kind] ?? `${label(e.kind)} was recorded in this workflow.`;
}
export function nextMarker(events: Entry[], current: number, kind: 'incident' | 'verdict') {
  const matches = (e: Entry) => (kind === 'incident' ? e.kind === 'incident' : !!e.repair);
  const next = events.find((e) => e.seq > current && matches(e)) ?? events.find(matches);
  return next?.seq;
}
export function Replay({ c, seq }: Props) {
  const [index, setIndex] = useState(Math.min(c.events.length - 1, seq - 1));
  const [speed, setSpeed] = useState(10);
  const [playing, play] = useState(false);
  const times = useMemo(() => offsets(c.events), [c.events]);
  const end = times.length - 1;
  const e = c.events[index]!;
  const [position, setPosition] = useState(times[index]!);
  const sample = e.observation;
  function jump(i: number) {
    play(false);
    const next = Math.max(0, Math.min(end, i));
    setIndex(next);
    setPosition(times[next]!);
  }
  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    let cursor = index;
    const origin = performance.now() - position / speed;
    let previous = 0;
    function tick(now: number) {
      while (cursor < end && times[cursor + 1]! <= (now - origin) * speed) cursor++;
      if (now - previous > 100 || cursor === end) {
        setPosition(Math.min(times[end]!, (now - origin) * speed));
        previous = now;
      }
      setIndex(cursor);
      if (cursor === end) play(false);
      else frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, speed, times]);
  const first = Math.max(0, Math.min(end - 10, index - 4));
  const incident = nextMarker(c.events, e.seq, 'incident');
  const verdict = nextMarker(c.events, e.seq, 'verdict');
  const progress = times[end]
    ? Math.round((position / times[end]!) * 100)
    : Math.round(((index + 1) / times.length) * 100);
  return (
    <div className="stack">
      <section className="panel player">
        <PanelTitle icon={History} title="Historical replay">
          <small className="cyan">
            {speed}× {speed === 1 ? 'recorded time' : 'compressed'} · Not live
          </small>
        </PanelTitle>
        <AgentRail active={e.agent} />
        <div className="markers">
          {incident && (
            <button className="secondary red" onClick={() => jump(incident - 1)}>
              Jump to incident <code>#{incident}</code>
            </button>
          )}
          {verdict && (
            <button className="secondary cyan" onClick={() => jump(verdict - 1)}>
              Jump to verdict <code>#{verdict}</code>
            </button>
          )}
          <span>{progress}% elapsed</span>
        </div>
        <progress max={100} value={progress} aria-label="Elapsed playback" />
        <div className="line">
          <code>
            {duration(Math.round(position))} / {duration(times[end]!)}
          </code>
          <code>
            Event {index + 1} of {times.length}
          </code>
        </div>
        <input
          aria-label="Scrub events"
          type="range"
          min={1}
          max={times.length}
          value={index + 1}
          onChange={(ev) => jump(+ev.target.value - 1)}
        />
        <div className="line">
          <div className="controls">
            <button
              className="icon"
              disabled={!index}
              onClick={() => jump(index - 1)}
              aria-label="Previous event"
            >
              <ChevronLeft />
            </button>
            <button
              className="primary"
              onClick={() => {
                if (index === end) jump(0);
                play(!playing);
              }}
            >
              {playing ? <Pause size={16} /> : <Play size={16} />}
              {playing ? 'Pause' : 'Play'}
            </button>
            <button
              className="icon"
              disabled={index === end}
              onClick={() => jump(index + 1)}
              aria-label="Next event"
            >
              <ChevronRight />
            </button>
          </div>
          <select aria-label="Playback speed" value={speed} onChange={(ev) => setSpeed(+ev.target.value)}>
            {[1, 5, 10, 30, 60, 120].map((n) => (
              <option key={n} value={n}>
                {n}×
              </option>
            ))}
          </select>
        </div>
      </section>
      <div className="split replay">
        <div className="panel rows">
          <div className="track-head">
            <small>Event · UTC · Agent · Activity</small>
          </div>
          {c.events.slice(first, first + 11).map((item) => (
            <ListItem
              key={item.seq}
              e={item}
              selected={e.seq === item.seq}
              click={() => jump(item.seq - 1)}
            />
          ))}
        </div>
        <section className="panel detail">
          <PanelTitle icon={Activity} title={`Event #${e.seq}`} />
          <small>{e.at}</small>
          <h3>{eventTitle(e)}</h3>
          <p key={e.seq} className={e.handoffFrom ? 'transfer cyan' : ''}>
            {describe(e)}
          </p>
          <p>
            {e.agent ? roles[e.agent].name : 'Omega'} · {label(e.kind)}
          </p>
          {e.gap && <p className="amber">Possible suspension before this record</p>}
          {e.integration && <p>{e.integration}</p>}
          {e.reason && <p>{e.reason}</p>}
          {sample && (
            <>
              <Badge value={sample.outcome} />
              <p>
                Seed {sample.seed} · {duration(sample.ms)}
              </p>
              <p>{sample.violations.join(' · ')}</p>
            </>
          )}
          {e.repair && <Badge value={e.repair.verdict} />}
          {e.framework?.status && <Badge value={e.framework.status} />}
          <small>Workflow</small>
          <CopyValue value={e.run} />
        </section>
      </div>
    </div>
  );
}
