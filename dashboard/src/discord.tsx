import { BellRing, Bot, ChevronRight, LockKeyhole, MessageSquareText, ShieldCheck } from 'lucide-react';
import type { Campaign } from '../server/data.ts';
import { timestamp } from './common.tsx';
import './discord.css';

const steps = [
  'Incident detected',
  'Repair proposed',
  'Skeptic verification',
  'Discord notification',
  'Human review',
  'Quality gate',
  'Merge eligibility',
];

export function DiscordShowcase({ c }: { c: Campaign }) {
  const receipt = c.rehearsal;
  const review = c.events.findLast(
    ({ repair: r }) =>
      r?.verdict === 'ACCEPTED_LOCALLY' &&
      r.passed &&
      r.typecheck &&
      !r.regression &&
      (!receipt || receipt.revision === r.revision),
  )?.repair;
  const s = c.stats;
  return (
    <section className="panel discord-showcase" aria-label="Discord review workflow">
      <div className="line">
        <div>
          <small>Human oversight · Discord</small>
          <h2>From finding to sign-off</h2>
        </div>
        <span className="dc-lock">
          <LockKeyhole size={14} /> Read-only preview
        </span>
      </div>
      <ol className="dc-flow" aria-label="Review process, not live progress">
        {steps.map((step, i) => (
          <li key={step}>
            <span>{String(i + 1).padStart(2, '0')}</span>
            {step}
            {i < steps.length - 1 && <ChevronRight aria-hidden size={14} />}
          </li>
        ))}
      </ol>
      <div className="dc-pair">
        <article>
          <div className="dc-by">
            <BellRing size={16} /> Notification preview
          </div>
          <div className="dc-embed">
            <strong>{review ? 'Booking repair · Review requested' : 'No verified repair to preview'}</strong>
            {review && (
              <p>
                Skeptic verified <code>{review.revision?.slice(7, 19)}</code> locally · {review.tests} tests
                and typecheck passed in this review.
              </p>
            )}
            <p>Only the server owner can approve for further review or reject in the private channel.</p>
          </div>
          {receipt && (
            <div className="dc-receipt">
              <ShieldCheck size={16} />
              <div>
                <strong>Rehearsal · Approved for review</strong>
                <br />
                {timestamp(receipt.decided)} · After the campaign
              </div>
            </div>
          )}
        </article>
        <article>
          <div className="dc-by">
            <MessageSquareText size={16} /> Example conversation · not a chat log
          </div>
          <p className="dc-question">How many repairs were actually new?</p>
          <div className="dc-answer">
            <Bot size={20} />
            <div>
              <strong>DÉJÀ VU · Local Gemma</strong>
              <p>
                New patches: {s.generated}. Mender reused existing proposals {s.reused}{' '}
                {s.reused === 1 ? 'time' : 'times'}. Distinct locally verified repairs: {s.verified}.
              </p>
              <p>Chat can explain the evidence. It cannot approve a release.</p>
            </div>
          </div>
        </article>
      </div>
      <p className="dc-note">
        {receipt
          ? 'Discord was demonstrated separately, not during this run. The rehearsal did not change its results.'
          : 'This illustrates the companion workflow, not a record of messages sent.'}{' '}
        Merge remains blocked without exact-commit SonarQube verification and human release approval.
      </p>
    </section>
  );
}
