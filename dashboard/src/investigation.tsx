import { useState } from 'react';
import {
  ChevronRight,
  Code2,
  Fingerprint,
  GitCompareArrows,
  ScanEye,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type { Campaign, Entry, Repair, Sample } from '../server/data.ts';
import {
  Badge,
  clock,
  Comparison,
  CopyValue,
  entries,
  label,
  LinkButton,
  matching,
  money,
  PanelTitle,
  scenarioNames,
  type View,
} from './common.tsx';

export function cases(c: Campaign) {
  const incidents = new Map<string, string | null>();
  for (const event of c.events) {
    for (const scenario of event.incidentScenarios)
      incidents.set(`${event.run}:${scenario}`, event.fingerprint);
  }
  return c.events.flatMap((e) => {
    const b = e.observation;
    if (e.agent !== 'echo' || b?.outcome !== 'violation') return [];
    return [{ ...e, observation: b, fingerprint: incidents.get(`${e.run}:${b.scenario}`) ?? null }];
  });
}
function Explanation({ sample: b }: { sample: Sample }) {
  const { observed: o, expected: x } = b;
  return (
    <p>
      {b.scenario === 'SC-008'
        ? 'A different customer reused the request ID. The contract requires HTTP 409, no booking disclosure and no state change.'
        : b.violations.includes('identicalRetry')
          ? 'The same request should return its original booking without a second charge.'
          : 'The recorded result violated the booking contract.'}{' '}
      The ledger recorded {o.bookings ?? '—'} bookings and {money(o.paid)} paid; expected {x.bookings ?? '—'}{' '}
      and {money(x.paid)}.
    </p>
  );
}
export function Incidents({ c, go }: View) {
  const [query, search] = useState('');
  const [scenario, filter] = useState('');
  const [selection, select] = useState(0);
  const all = cases(c);
  const matches = all.filter(
    (e) =>
      (!scenario || scenario === e.observation.scenario) &&
      [
        e.fingerprint,
        e.scenario,
        e.run,
        e.observation.seed,
        ...e.observation.violations,
        scenarioNames[e.observation.scenario],
      ]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const item = matches.find((e) => e.seq === selection) ?? matches[0];
  const after = item ? matching(c, item).at(-1)?.observation : null;
  return (
    <div className="stack">
      <div className="filters">
        <label>
          <Search size={18} />
          <input
            type="search"
            placeholder="Search ID, seed or invariant"
            aria-label="Search incidents"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <select value={scenario} aria-label="Filter scenario" onChange={(e) => filter(e.target.value)}>
          <option value="">All scenarios</option>
          {[...new Set(all.map((e) => e.observation.scenario))].map((id) => (
            <option key={id}>{id}</option>
          ))}
        </select>
        <span>
          {matches.length} {matches.length === 1 ? 'occurrence' : 'occurrences'} · {c.stats.defects} distinct{' '}
          {c.stats.defects === 1 ? 'defect' : 'defects'}
        </span>
      </div>
      {!item ? (
        <section className="panel empty">
          {all.length ? 'No matching occurrences.' : 'No baseline violations recorded.'}
        </section>
      ) : (
        <div className="explorer">
          <div className="panel choices">
            {matches.map((e) => (
              <button key={e.seq} aria-pressed={e.seq === item.seq} onClick={() => select(e.seq)}>
                <div>
                  <code>
                    {e.scenario} · {clock(e.at)}
                  </code>
                  <strong>{scenarioNames[e.observation.scenario]}</strong>
                  <p>Seed {e.observation.seed}</p>
                </div>
                <ChevronRight size={15} />
              </button>
            ))}
          </div>
          <section className="panel detail">
            <PanelTitle title={item.fingerprint ?? 'Unassigned incident'} icon={Fingerprint}>
              <Badge value="violation" />
            </PanelTitle>
            <h3>
              {item.scenario} · {scenarioNames[item.observation.scenario]}
            </h3>
            <Explanation sample={item.observation} />
            <div className="tags">
              {item.observation.violations.map((rule) => (
                <code key={rule}>{rule}</code>
              ))}
            </div>
            <Comparison before={item.observation} after={after ?? undefined} />
            <p>
              Candidate column:{' '}
              {after ? `last matching check · ${after.outcome}` : 'no matching check recorded'}.
            </p>
            <small>Reproduce locally · seed {item.observation.seed}</small>
            <div className="tags">
              {Object.entries(item.observation.parameters)
                .filter(([, n]) => n > 0)
                .map(([name, n]) => (
                  <code key={name}>
                    {name}: {n}
                  </code>
                ))}
            </div>
            <CopyValue value={item.observation.reproduce} />
            <div className="line">
              <h3>Associated reviews</h3>
              <LinkButton onClick={() => go('Evidence Replay', item.seq)}>Replay event</LinkButton>
            </div>
            {!entries(c).some((e) => e.run === item.run && e.repair.fingerprint === item.fingerprint) && (
              <p>No matching review recorded.</p>
            )}
            {entries(c)
              .filter((e) => e.run === item.run && e.repair.fingerprint === item.fingerprint)
              .map((e) => (
                <button key={e.seq} className="review-link" onClick={() => go('Repair Lab', e.seq)}>
                  {e.repair.reused ? 'Reuse' : `Attempt ${e.repair.attempt}`}
                  <Badge value={e.repair.verdict} />
                  <ChevronRight size={16} />
                </button>
              ))}
          </section>
        </div>
      )}
    </div>
  );
}
function Detector({ c }: { c: Campaign }) {
  const fx = c.falseFix;
  return (
    <section className="panel detector">
      <PanelTitle icon={ScanEye} title="False Fix Detector">
        <small>Historical case · Phase 3</small>
      </PanelTitle>
      {fx ? (
        <>
          <h3>Seven checks passed. The eighth exposed another customer's booking.</h3>
          <p>
            SC-008 asks a different customer to reuse an existing request ID. The server must refuse it
            without revealing the original booking or changing the ledger.
          </p>
          <div className="checks">
            {Object.keys(scenarioNames).map((id) => (
              <span key={id} className={id === 'SC-008' ? 'red' : 'green'}>
                {id === 'SC-008' ? <ShieldAlert /> : <ShieldCheck />}
                {id}
              </span>
            ))}
          </div>
          <div className="halves compare-fix">
            <article>
              <div className="line">
                <small>Attempt 2 · 7 / 8</small>
                <Badge value="REJECTED" />
              </div>
              <strong className="red">
                HTTP {fx.status} instead of {fx.expected}
              </strong>
              <p>
                The ledger still showed {fx.payments} payment, but the response returned the first customer's
                booking. Skeptic flagged {fx.violations.join(' and ')}.
              </p>
              <small>Historical workflow</small>
              <CopyValue value={fx.id} />
            </article>
            <article>
              {fx.accepted ? (
                <>
                  <div className="line">
                    <small>Later candidate · 8 / 8</small>
                    <Badge value="ACCEPTED_LOCALLY" />
                  </div>
                  <strong className="green">HTTP {fx.accepted.status} · Conflict</strong>
                  <p>
                    The response contained only an error. No booking was disclosed and the ledger stayed at{' '}
                    {fx.accepted.payments} payment. Skeptic also recorded {fx.accepted.tests ?? '—'} passing
                    tests.
                  </p>
                  <small>Historical workflow</small>
                  <CopyValue value={fx.accepted.id} />
                </>
              ) : (
                <p>Later verification receipt unavailable.</p>
              )}
            </article>
          </div>
          <p className="decision">
            A correct balance alone cannot prove privacy. Local acceptance still requires an exact-commit
            remote gate and human approval before merging.
          </p>
        </>
      ) : (
        <p>The historical SC-008 receipt is unavailable. No demonstration data has been substituted.</p>
      )}
    </section>
  );
}
function RepairDetail({ c, e, r }: { c: Campaign; e: Entry; r: Repair }) {
  const [which, choose] = useState(0);
  const baselines = cases(c).filter((b) => b.run === e.run && b.fingerprint === r.fingerprint);
  const b = baselines[which];
  const after =
    b && r.revision ? matching(c, b, r.revision).find((item) => item.seq < e.seq)?.observation : null;
  const lines = r.patch ? c.diffs[r.patch] : null;
  return (
    <section className="panel detail">
      <PanelTitle icon={ShieldCheck} title="Skeptic verdict">
        <Badge value={r.verdict} />
      </PanelTitle>
      <p>{r.reasons.join(' · ') || 'Detailed reason unavailable'}</p>
      <div className="facts">
        <div>
          <small>Tests run</small>
          <b>{r.tests ?? '—'}</b>
        </div>
        <div>
          <small>Suite</small>
          <b>{result(r.passed)}</b>
        </div>
        <div>
          <small>Typecheck</small>
          <b>{result(r.typecheck)}</b>
        </div>
        <div>
          <small>Merge</small>
          <b className="amber">Blocked</b>
        </div>
      </div>
      <p>No candidate Cloud result or human approval recorded.</p>
      <small>
        {r.reused ? 'Reused Tirion source' : 'Proposal source'} · {r.source ?? 'Unavailable'}
      </small>
      <small>Candidate revision</small>
      {r.revision ? <CopyValue value={r.revision} /> : <p>No candidate materialized.</p>}
      {r.patch && (
        <>
          <small>Patch digest</small>
          <CopyValue value={r.patch} />
        </>
      )}
      <div className="line">
        <h3>
          <GitCompareArrows size={17} />
          Before / after
        </h3>
        <select aria-label="Comparison scenario" value={which} onChange={(ev) => choose(+ev.target.value)}>
          {baselines.map((item, i) => (
            <option key={item.seq} value={i}>
              {item.scenario}
            </option>
          ))}
        </select>
      </div>
      {b && <Comparison before={b.observation} after={after ?? undefined} />}
      <h3>
        <Code2 size={17} />
        Guard insertion · sample-app/store.ts
      </h3>
      {lines?.length ? (
        <pre>{lines.join('\n')}</pre>
      ) : (
        <p>
          {import.meta.env.MODE === 'demo'
            ? 'Code is withheld from the public recording. Compare the measured outcomes above.'
            : 'No independently matched structured diff available.'}
        </p>
      )}
    </section>
  );
}
export const result = (v: boolean | null) => (v === null ? '—' : v ? 'Passed' : 'Failed');
export function Lab({ c, seq }: View & { seq: number }) {
  const reviews = entries(c);
  const [selected, set] = useState(seq);
  const e = reviews.find((row) => row.seq === selected) ?? reviews.at(-1);
  return (
    <div className="stack">
      <Detector c={c} />
      <div className="line">
        <h2>Repair history</h2>
        <span>
          New: {c.stats.generated} · Reused: {c.stats.reused} · Rejected: {c.stats.rejected}
        </span>
      </div>
      {e ? (
        <div className="explorer">
          <div className="panel choices">
            {reviews.map((row) => (
              <button key={row.seq} aria-pressed={row.seq === e.seq} onClick={() => set(row.seq)}>
                <div>
                  <code>
                    {clock(row.at)} UTC · #{row.seq}
                  </code>
                  <strong>{row.repair.reused ? 'Reused repair' : `Attempt ${row.repair.attempt}`}</strong>
                  <p>{label(row.repair.verdict)}</p>
                </div>
                <ChevronRight size={15} />
              </button>
            ))}
          </div>
          <RepairDetail key={e.seq} c={c} e={e} r={e.repair} />
        </div>
      ) : (
        <p>No recorded Skeptic reviews in this campaign.</p>
      )}
    </div>
  );
}
