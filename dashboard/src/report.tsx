import { SendReport } from './send-report.tsx';
import { IntegrationPanel } from './integration.tsx';
import { Briefing, handover } from './briefing.tsx';
import { DiscordShowcase } from './discord.tsx';
import {
  Clock3,
  Download,
  FileCheck2,
  GitBranch,
  LockKeyhole,
  Printer,
  ShieldCheck,
  UserRoundCheck,
} from 'lucide-react';
import {
  Badge,
  CopyValue,
  duration,
  entries,
  LinkButton,
  money,
  PanelTitle,
  runLabel,
  timestamp,
  type View,
} from './common.tsx';
import { result } from './investigation.tsx';
import { Impact } from './overview.tsx';

// Public release receipt, separate from any observation inside a private campaign.
const release = {
  revision: 'fb02ce6edf1987f4ca64977d691bc705f43ef83a',
  analysis: '1d6bcbbb-ac82-4461-aa2a-5ed5807b2f61',
  project: 'SANDHIYAPRIYADHARSHINI_DEJA-VU',
  branch: 'main',
  status: 'passed',
};
export function groupChecks(c: View['c']) {
  const groups = new Map<string, ReturnType<typeof entries>>();
  for (const item of entries(c)) {
    const key = item.repair.revision ?? `Attempt at event #${item.seq}`;
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }
  return Array.from(groups);
}
export function Gates({ c, go }: View) {
  const groups = groupChecks(c);
  const framework = c.events.filter((e) => e.kind === 'quality_gate');
  return (
    <div className="stack">
      <IntegrationPanel c={c} />
      <section className="panel detail">
        <PanelTitle icon={GitBranch} title="Published framework · SonarQube Cloud">
          <Badge value={release.status} />
        </PanelTitle>
        <p>
          Phase 4 release record · {release.project} · {release.branch}. Not a live check of the current
          branch or a candidate.
        </p>
        <CopyValue value={release.revision} />
        <small>Analysis ID · {release.analysis}</small>
        <h3>Framework observed during campaign</h3>
        {framework.length ? (
          framework.map((e) => (
            <div key={e.seq} className="line">
              <code>{e.framework?.revision ?? 'No revision available'}</code>
              <Badge value={e.framework?.status ?? 'unknown'} />
            </div>
          ))
        ) : (
          <p>Unavailable</p>
        )}
      </section>
      <section className="panel">
        <PanelTitle icon={ShieldCheck} title="Campaign · isolated candidates">
          <LinkButton onClick={() => go('Repair Lab')}>Repair Lab</LinkButton>
        </PanelTitle>
        <p>Checks apply to each isolated source digest. The framework gate does not transfer.</p>
        {groups.length ? (
          groups.map(([revision, checks]) => {
            const latest = checks.at(-1)!.repair;
            return (
              <details className="gate-group" key={revision}>
                <summary>
                  <code>{latest.revision ? revision.slice(7, 23) : revision}</code>
                  <span>
                    {checks.length} {checks.length === 1 ? 'review' : 'reviews'} · latest
                  </span>
                  <Badge value={latest.verdict} />
                </summary>
                {latest.revision && <CopyValue value={revision} />}
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Review · UTC</th>
                        <th>Workflow</th>
                        <th>Local verdict</th>
                        <th>Tests run</th>
                        <th>Suite</th>
                        <th>Typecheck</th>
                        <th>Cloud</th>
                      </tr>
                    </thead>
                    <tbody>
                      {checks.map(({ seq, at, run, repair: r }) => (
                        <tr key={seq}>
                          <td>
                            <button className="link" onClick={() => go('Repair Lab', seq)}>
                              #{seq} · {timestamp(at)}
                            </button>
                          </td>
                          <td>
                            <CopyValue value={run} short />
                          </td>
                          <td>
                            <Badge value={r.verdict} />
                          </td>
                          <td>{r.tests ?? '—'}</td>
                          <td>{result(r.passed)}</td>
                          <td>{result(r.typecheck)}</td>
                          <td>{r.revision ? 'Unavailable' : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            );
          })
        ) : (
          <p>No local candidate verdicts recorded.</p>
        )}
      </section>
      <div className="halves">
        <section className="panel">
          <PanelTitle icon={UserRoundCheck} title="Campaign · human approval">
            <Badge value="pending" />
          </PanelTitle>
          <p>
            No human release approval is recorded. Discord reviews cannot grant it. Review the isolated change
            and the independent verification evidence.
          </p>
        </section>
        <section className="panel">
          <PanelTitle icon={LockKeyhole} title="Campaign · merge eligibility">
            <Badge value="blocked" />
          </PanelTitle>
          <p>
            The campaign recorded no exact Git analysis for its candidates. Publication and merging are not
            available here.
          </p>
        </section>
      </div>
    </div>
  );
}
export function Report({ c, go }: View) {
  const s = c.stats;
  const scenarios = [
    ...new Set(c.events.flatMap((e) => (e.observation ? [e.observation.scenario] : []))),
  ].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const report = {
    title: 'The Morning After',
    campaign: c.id,
    type: runLabel(c),
    status: c.status,
    startedUtc: c.started,
    lastRecordUtc: c.updated,
    sourceHead: c.head,
    targetMs: c.target,
    stats: s,
    units: 'Durations in milliseconds; before and after in simulated INR paise',
    scenarios,
    decisions: c.decisions,
    briefing: handover(c).lines,
    discord: { rehearsalOnly: c.rehearsal, deliveries: c.deliveries, reviews: c.phoneReviews },
    reviews: entries(c).map((e) => e.repair),
    postCampaignVerification: c.verification,
    frameworkRelease: release,
    candidateCloud: 'unavailable',
    humanApproval: 'not recorded',
    mergeEligible: false,
  };
  return (
    <div className="stack report">
      <div className="line">
        <span>
          {timestamp(c.started)} → {timestamp(c.updated)} {c.status === 'running' ? '(last record)' : ''}
        </span>
        <div className="controls">
          <a
            className="secondary"
            href={`data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(report, null, 2))}`}
            download={`morning-${c.id}.json`}
          >
            <Download size={15} />
            Export JSON
          </a>
          <button className="secondary" onClick={() => window.print()}>
            <Printer size={15} />
            Print / Save PDF
          </button>
          <SendReport key={c.id} id={c.id} running={c.status==='running'} />
        </div>
      </div>
      <Briefing key={c.id + c.updated} c={c} go={go} />
      <IntegrationPanel c={c} compact go={go} />
      <section className="panel brief">
        <small>{runLabel(c)} · Executive summary</small>
        <h2>
          {s.defects} distinct {s.defects === 1 ? 'defect' : 'defects'}. {s.verified} locally verified{' '}
          {s.verified === 1 ? 'repair' : 'repairs'}.
        </h2>
        <p>
          Omega completed {s.workflows} {s.workflows === 1 ? 'workflow' : 'workflows'}. Echo and Skeptic
          recorded {s.scenarios} scenario executions across {s.configs} configurations, including {s.checks}{' '}
          independent candidate checks. The regression suites recorded {s.tests} test executions.
        </p>
        <p>
          Mender reused existing proposals {s.reused === 1 ? 'once' : `${s.reused} times`}. Generation
          attempts: {s.attempts}. Distinct new patches: {s.generated}. Skeptic recorded {s.rejected}{' '}
          {s.rejected === 1 ? 'rejection' : 'rejections'} and {s.regressions}{' '}
          {s.regressions === 1 ? 'regression' : 'regressions'}. No candidate is approved for merge.
        </p>
        <div className="report-impact">
          <span>Simulated net discrepancy</span>
          <strong>
            {money(s.before)} → {money(s.after)}
          </strong>
        </div>
        <div className="tags">
          {scenarios.map((id) => (
            <code key={id}>{id}</code>
          ))}
        </div>
      </section>
      <div className="halves">
        <Impact c={c} />
        <section className="panel">
          <PanelTitle title="Runtime continuity" icon={Clock3} />
          <dl>
            {[
              ['Autonomous runtime', duration(s.runtime)],
              ['Target', duration(c.target)],
              ['Active processing', duration(s.active)],
              ['Waiting', duration(s.waiting)],
              ['Offline / unobserved', duration(s.offline)],
              ['Inactivity gaps', s.gaps],
              ['Checkpoint recoveries', s.recoveries],
              ['Integration failures', s.failures],
            ].map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          <p className="continuity">
            {s.runtime < 21600000
              ? 'Under six hours of measured runtime.'
              : 'Cumulative time is not proof of continuous activity.'}{' '}
            {s.gaps || s.recoveries
              ? 'Inspect interruptions before making any duration claim.'
              : 'No gaps or recoveries were flagged.'}{' '}
            The log cannot establish human absence.
          </p>
        </section>
      </div>
      <DiscordShowcase c={c} />
      <section className="panel">
        <PanelTitle title="Human decisions" icon={FileCheck2} />
        {!!c.deliveries?.length && (
          <details>
            <summary>Discord delivery history · last {c.deliveries.length}</summary>
            {c.deliveries.map(({ mode, kind, delivered }, index) => (
              <p key={delivered + index}>
                {mode === 'demo' ? 'Rehearsal' : 'Live'} ·{' '}
                {kind === 'report' ? 'Morning Report' : 'Review card'} delivered · {timestamp(delivered)}
              </p>
            ))}
          </details>
        )}
        {c.phoneReviews === null && <p>Discord review history unavailable.</p>}
        {!!c.phoneReviews?.length && (
          <div>
            <h3>Discord reviews</h3>
            {c.phoneReviews.map(({ revision, mode, decision, decided }) => (
              <p key={revision + decided + mode}>
                {mode === 'demo' ? 'Rehearsal only' : 'Server owner'} ·{' '}
                {decision === 'approve' ? 'Approved for review' : 'Rejected'} ·{' '}
                <code>{revision.slice(7, 23)}</code> · {timestamp(decided)}
              </p>
            ))}
            <p>These decisions do not authorize a merge. The original campaign record follows.</p>
          </div>
        )}
        {c.decisions.length ? (
          c.decisions.map((d) => (
            <p className="amber" key={d}>
              {d}
            </p>
          ))
        ) : (
          <p>No explicit decision requests recorded.</p>
        )}
        {s.verified > 0 && (
          <p>
            The campaign ended without release approval. See the separate integration verification for later
            checks. This report cannot merge changes.
          </p>
        )}
        <p>
          Simulated discrepancies are absolute net payment differences across fixtures: {money(s.before)}{' '}
          baseline and {money(s.after)} on candidates. No real money moved. Recorded intervals do not
          establish uninterrupted operation.
        </p>
      </section>
    </div>
  );
}
