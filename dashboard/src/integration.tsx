import { Workflow } from 'lucide-react';
import { Badge, CopyValue, label, LinkButton, PanelTitle, timestamp, type View } from './common.tsx';
import { result } from './investigation.tsx';
import './integration.css';

const title = 'Post-campaign integration verification';
const project = 'SANDHIYAPRIYADHARSHINI_DEJA-VU';
export function IntegrationPanel({
  c,
  compact,
  go,
}: Pick<View, 'c'> & Partial<Pick<View, 'go'>> & { compact?: boolean }) {
  const latest = c.verification;
  if (!latest)
    return compact ? null : (
      <section className="panel">
        <PanelTitle title={title} icon={Workflow} />
        <p>No independent receipt available. Campaign checks are shown separately below.</p>
      </section>
    );
  const pair = latest.comparison;
  const [run, other] = pair?.rounds.at(-1)?.remote ? [pair, latest] : [latest, pair];
  const last = run.rounds.at(-1);
  const eligible = run.state === 'eligible';
  const host = run.state === 'host-required';
  const branch = `branch-dv-${run.id.replaceAll('-', '')}`;
  const stages = [
    ['Omega', run.incident ? 'completed' : 'review', `Echo · ${run.violations} violations`],
    [
      'Tirion',
      host ? 'host needed' : last?.origin === 'reused' ? 'reused' : (last?.proposal ?? 'not started'),
      last?.source ? 'Audited history' : 'Scoped proposal',
    ],
    ['Skeptic', last?.local ?? 'not started', last ? `${last.scenarios}/8 controls` : 'Independent checks'],
    [
      'SonarQube',
      last?.remote ?? 'not checked',
      last?.pullRequest
        ? `PR #${last.pullRequest} · ${last.observed?.slice(0, 8) ?? 'unverified'}`
        : last?.analysis
          ? 'See analysis below'
          : 'No analysis ID',
    ],
    [
      'Human Review',
      eligible ? 'passed' : 'blocked',
      run.approved ? 'Release approved' : 'No release approval',
    ],
  ] as const;
  return (
    <section className="panel integration">
      <PanelTitle title={title} icon={Workflow}>
        <Badge
          value={eligible ? 'passed' : 'blocked'}
          text={eligible ? 'Eligible at check' : 'Release blocked'}
        />
      </PanelTitle>
      <small>Separate run · {timestamp(run.updated)} · not part of the campaign totals</small>
      {compact ? (
        <div className="line">
          <p>
            {last
              ? `Tirion ${last.origin === 'reused' ? 'repair reused' : `attempt: ${last.proposal}`} · Skeptic ${last.scenarios}/8 · Cloud ${last.remote ?? 'not checked'}`
              : 'No candidate reviewed'}
          </p>
          {go && <LinkButton onClick={() => go('Quality Gates')}>View pipeline</LinkButton>}
        </div>
      ) : (
        <>
          <ol className="pipeline">
            {stages.map(([name, state, detail], i) => (
              <li key={name}>
                <strong>
                  <small>0{i + 1}</small> {name}
                </strong>
                <Badge value={state} />
                <small>{detail}</small>
              </li>
            ))}
          </ol>
          <div className="line">
            <span>
              Omega run <CopyValue value={run.id} />
            </span>
            <span>
              Corrections: {Math.max(0, run.rounds.length - 1)} · {run.rounds.length}/3 rounds
            </span>
          </div>
          {run.rounds.map((r, index) => (
            <details key={r.finished} open={r === last}>
              <summary>
                Round {index + 1} ·{' '}
                {r.origin === 'reused' ? 'Reused Tirion repair' : `Fresh attempt · ${r.proposal}`} ·{' '}
                {label(r.local)}
              </summary>
              {r.source && (
                <p>
                  Original Tirion run <CopyValue value={r.source} />
                </p>
              )}
              {r.patch && (
                <p>
                  Patch <CopyValue value={r.patch} />
                </p>
              )}
              <p>
                Scenarios {r.scenarios}/8 · Regressions {result(r.regression)} ({r.tests ?? '—'}) · Typecheck{' '}
                {result(r.typecheck)} · Scope {r.revision ? 'verified' : 'not confirmed'}
              </p>
              {r.revision && (
                <p>
                  Candidate <CopyValue value={r.revision} />
                </p>
              )}
              {r.checked && (
                <p>
                  Cloud · {r.remote}
                  {r.http && ` (HTTP ${r.http})`} · {timestamp(r.checked)} · {r.findings} scoped findings
                  returned
                </p>
              )}
              {r.observed && r.observed !== r.revision && (
                <p>
                  Observed instead <CopyValue value={r.observed} />
                </p>
              )}
              {r.analysis && (
                <a
                  className="link"
                  href={`https://sonarcloud.io/api/qualitygates/project_status?analysisId=${encodeURIComponent(r.analysis)}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Analysis · {r.analysis}
                </a>
              )}
              {r.pullRequest && (
                <>
                  <a
                    className="link"
                    href={`https://sonarcloud.io/dashboard?id=${project}&pullRequest=${r.pullRequest}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    PR #{r.pullRequest} gate (current)
                  </a>
                  <a
                    className="link"
                    href={`https://github.com/SANDHIYAPRIYADHARSHINI/DEJA-VU/pull/${r.pullRequest}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    GitHub review
                  </a>
                </>
              )}
              {r.analyzed && (
                <p>
                  Analyzed · {timestamp(r.analyzed)}
                  {!r.analysis && ' · Analysis ID not returned'}
                </p>
              )}
              {r.analysis && !r.pullRequest && (
                <a
                  className="link"
                  href={`https://sonarcloud.io/dashboard?id=${project}&branch=${branch}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Cloud branch (current)
                </a>
              )}
            </details>
          ))}
        </>
      )}
      {host && <p>Resume in host PowerShell for Tirion. No new proposal was generated for this step.</p>}
      {['investigate', 'exhausted'].includes(run.state) && (
        <p>Human investigation required. Automatic corrections stopped.</p>
      )}
      <p>
        {run.approved
          ? `Approved at ${timestamp(run.approved)}. Recheck before release.`
          : `Outstanding: ${run.missing.join(' · ')}`}
      </p>
      {other && (
        <details open={!compact}>
          <summary>
            Separate {other.rounds[0]?.origin === 'fresh' ? 'fresh Tirion' : 'repair reuse'} run ·{' '}
            {other.state} · {other.rounds.length} rounds
          </summary>
          <p>
            <CopyValue value={other.id} /> · {timestamp(other.updated)} ·{' '}
            {Math.max(0, other.rounds.length - 1)} corrections
          </p>
          {other.rounds.map((a, i) => (
            <p key={a.finished}>
              {i + 1}. {a.proposal} ·{' '}
              {a.proposal === 'proposed'
                ? `${a.scenarios}/8 scenarios · Regressions ${result(a.regression)} (${a.tests ?? '—'}) · Typecheck ${result(a.typecheck)}`
                : 'No accepted proposal'}{' '}
              · {label(a.local)} · Cloud {a.remote ?? 'not checked'}
            </p>
          ))}
          <p>
            {other.state === 'exhausted'
              ? 'Attempt limit reached. Human investigation required.'
              : `Decision: ${other.state}`}
          </p>
        </details>
      )}
      {!compact && (
        <small>
          Recorded decision only. Discord reviews cannot approve a release. Nothing merges from this screen.
        </small>
      )}
    </section>
  );
}
