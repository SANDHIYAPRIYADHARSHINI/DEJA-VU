import { useEffect, useRef, useState } from 'react';
import { Copy, Square, Volume2 } from 'lucide-react';
import { duration, money, runLabel, type View } from './common.tsx';

export function spokenDuration(ms: number) {
  const display = duration(ms);
  if (display.endsWith(' ms')) return `${ms} milliseconds`;
  return display.replace('s', ' seconds').replace('m ', ' minutes ').replace('h ', ' hours ');
}

export function handover(c: View['c']) {
  const s = c.stats;
  const duplicate = c.events.some(
    (e) =>
      e.agent === 'echo' &&
      e.observation?.outcome === 'violation' &&
      e.observation.violations.includes('identicalRetry') &&
      (e.observation.observed.bookings ?? 0) > 1,
  );
  let next = 'Check the incident evidence before approving any repair.';
  if (s.verified)
    next = 'Review the patch, run SonarQube on the exact candidate commit and obtain human approval.';
  if (s.regressions || s.failures)
    next = 'Investigate failed checks and integrations before considering a release.';
  if (c.status !== 'completed')
    next = 'Inspect the last checkpoint and incident evidence. These results are partial.';
  const lines = [
    `${runLabel(c)} · ${c.status} · ${duration(s.runtime)} recorded`,
    duplicate
      ? 'A repeated request created duplicate bookings in the test app.'
      : `Distinct defects recorded: ${s.defects}.`,
    `Omega ran ${s.scenarios.toLocaleString('en-US')} scenarios across ${s.configs.toLocaleString('en-US')} configurations.`,
    `Local repairs verified: ${s.verified}. Repair reuses: ${s.reused}. New patches: ${s.generated}.`,
    s.before != null && s.after != null && s.checks > 0
      ? `Simulated payment discrepancy: ${money(s.before)} on the baseline, ${money(s.after)} on candidates.`
      : '',
    `Skeptic recorded ${s.checks.toLocaleString('en-US')} candidate checks and ${s.tests.toLocaleString('en-US')} regression test executions.`,
    `Regressions: ${s.regressions}. Integration failures: ${s.failures}.`,
    c.rehearsal
      ? 'After the shift, the owner approved a Discord rehearsal for review only. This is not release approval.'
      : '',
    s.gaps || s.recoveries ? `Review runtime continuity. Gaps: ${s.gaps}. Recoveries: ${s.recoveries}.` : '',
    `Merge blocked. ${next}`,
  ].filter(Boolean);
  return { lines, next, duplicate };
}

export function Briefing({ c, go }: View) {
  const { lines, next, duplicate } = handover(c);
  const [feedback, setFeedback] = useState('');
  const [playing, setPlaying] = useState(false);
  const current = useRef<SpeechSynthesisUtterance | null>(null);
  useEffect(
    () => () => {
      if (current.current) {
        current.current = null;
        window.speechSynthesis.cancel();
      }
    },
    [],
  );
  const message = ['DÉJÀ VU · Morning Report', ...lines, `Campaign ${c.id}`].join('\n');
  async function copy() {
    try {
      await navigator.clipboard.writeText(message);
      setFeedback('Copied for Slack, Discord or email.');
    } catch {
      setFeedback('Clipboard unavailable. Select the text in the transcript to copy it.');
    }
  }
  function listen() {
    setFeedback('');
    if (current.current) {
      current.current = null;
      window.speechSynthesis.cancel();
      setPlaying(false);
      return;
    }
    try {
      const speech = new SpeechSynthesisUtterance(
        'Good morning. ' +
          lines
            .join('. ')
            .replaceAll('₹', 'rupees ')
            .replace(duration(c.stats.runtime), spokenDuration(c.stats.runtime))
            .replaceAll('..', '.'),
      );
      speech.lang = 'en-IN';
      const finish = (failed: boolean) => {
        if (current.current !== speech) return;
        current.current = null;
        setPlaying(false);
        if (failed) setFeedback('Audio unavailable. Open the transcript below.');
      };
      speech.onend = () => finish(false);
      speech.onerror = () => finish(true);
      current.current = speech;
      setPlaying(true);
      window.speechSynthesis.speak(speech);
    } catch {
      current.current = null;
      setPlaying(false);
      setFeedback('Audio unavailable. Open the transcript below.');
    }
  }
  return (
    <section className="panel handover">
      <div className="line">
        <small>Shift handover</small>
        <div className="controls">
          <button className="primary" onClick={listen}>
            {playing ? <Square size={15} /> : <Volume2 size={16} />}
            {playing ? 'Stop audio' : 'Listen to briefing'}
          </button>
          <button className="secondary" onClick={copy}>
            <Copy size={15} />
            Copy team update
          </button>
        </div>
      </div>
      <h2>{duplicate ? 'One request, multiple bookings' : 'What needs your attention'}</h2>
      <p>
        {duplicate && 'Echo reproduced duplicate bookings on retry. '}
        <strong className="amber">Merge blocked.</strong> {next}
      </p>
      <div className="controls">
        <button className="link" onClick={() => go('Incidents')}>
          Inspect incidents →
        </button>
        <button className="link" onClick={() => go('Repair Lab')}>
          Review repairs →
        </button>
        <button className="link" onClick={() => go('Quality Gates')}>
          Check approvals →
        </button>
      </div>
      <div role="status">{feedback}</div>
      <details>
        <summary>Briefing transcript</summary>
        <p>{message}</p>
      </details>
    </section>
  );
}
