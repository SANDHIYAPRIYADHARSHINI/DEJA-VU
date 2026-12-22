import {
  Activity,
  ArrowUpRight,
  Braces,
  Check,
  Copy,
  Radar,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { Campaign, Entry, Sample } from '../server/data.ts';

export const pages = [
  'Overview',
  'Agent Observatory',
  'Incidents',
  'Repair Lab',
  'Evidence Replay',
  'Morning Report',
  'Quality Gates',
] as const;
export type Page = (typeof pages)[number];
export type View = { c: Campaign; go: (page: Page, seq?: number) => void };
export const roles = {
  scout: {
    icon: Radar,
    name: 'Scout',
    role: 'Risk prioritization',
    description:
      'Chooses what to investigate next using earlier incidents, test coverage and Gemma advice when available.',
  },
  echo: {
    icon: Activity,
    name: 'Echo',
    role: 'Fault injection',
    description:
      'Recreates failures in isolated bookings and checks what the server said against what the database saved.',
  },
  mender: {
    icon: Braces,
    name: 'Mender',
    role: 'Repair selection',
    description: 'Looks for a compatible repair in memory before asking Tirion to propose a new change.',
  },
  skeptic: {
    icon: ShieldCheck,
    name: 'Skeptic',
    role: 'Independent verification',
    description:
      'Independently checks the change in a fresh workspace, replays the booking scenarios and checks tests and types.',
  },
};
export type Agent = keyof typeof roles;
export const agents = Object.keys(roles) as Agent[];
export const scenarioNames = {
  'SC-001': 'Single booking',
  'SC-002': 'Duplicate delivery',
  'SC-003': 'Crash after commit',
  'SC-004': 'Last-seat contention',
  'SC-005': 'New request, same customer',
  'SC-006': 'Repeated cancellation',
  'SC-007': 'Delayed response',
  'SC-008': 'Cross-customer conflict',
};
export const clock = (at: string) => at.slice(11, 19);
export const date = (at: string) =>
  new Date(at).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
export const money = (paise: number | null) =>
  paise === null ? '—' : `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
export const pad = (n: number) => String(n).padStart(2, '0');
export function duration(ms: number | null) {
  if (ms === null) return '—';
  if (ms < 1000) return `${ms} ms`;
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${(ms / 1000).toFixed(1)}s`;
  return `${seconds >= 3600 ? `${Math.floor(seconds / 3600)}h ` : ''}${Math.floor(seconds / 60) % 60}m ${pad(seconds % 60)}s`;
}
export const label = (text: string) =>
  text
    .toLowerCase()
    .replaceAll('_', ' ')
    .replace(/^./, (c) => c.toUpperCase());
export function runLabel(
  c: Pick<Campaign, 'smoke' | 'target' | 'started' | 'updated' | 'status'> & Partial<Pick<Campaign, 'stats'>>,
) {
  if (c.smoke) return 'Smoke test';
  if (c.target <= 3600000) return 'Short run';
  // Only describe an observed night crossing, never infer that the operator slept.
  const start = new Date(c.started);
  const end = new Date(c.updated);
  if (
    c.status === 'completed' &&
    c.stats &&
    c.stats.runtime >= 21600000 &&
    c.stats.workflows > 0 &&
    !c.stats.gaps &&
    !c.stats.recoveries &&
    start.getUTCHours() >= 18 &&
    end.getUTCHours() < 12 &&
    c.started.slice(0, 10) !== c.updated.slice(0, 10)
  )
    return 'Overnight · UTC';
  return 'Campaign';
}
export function timestamp(at: string) {
  return `${date(at)} · ${clock(at)} UTC`;
}
export function tone(state?: string | null) {
  if (['ACCEPTED_LOCALLY', 'passed', 'completed', 'verification_passed'].includes(state ?? ''))
    return 'green';
  if (
    [
      'REJECTED',
      'violation',
      'failed',
      'integration_failure',
      'candidate_rejected',
      'harness_error',
    ].includes(state ?? '')
  )
    return 'red';
  return state === 'running' ? 'cyan' : 'amber';
}
export function Badge({ value, text }: { value: string; text?: string | undefined }) {
  return (
    <span className={`badge ${tone(value)}`}>
      <i />
      {text ?? label(value)}
    </span>
  );
}
export function PanelTitle({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="panel-title">
      <h2>
        <Icon size={18} />
        {title}
      </h2>
      {children}
    </div>
  );
}
export function LinkButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button className="link" onClick={onClick}>
      {children}
      <ArrowUpRight size={15} />
    </button>
  );
}
export function CopyValue({ value, short = false }: { value: string; short?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className="copy"
      title={`Copy ${value}`}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1800);
        } catch {
          window.prompt('Copy this value', value);
        }
      }}
    >
      <span>{short ? value.slice(0, 8) : value}</span>
      {copied ? <Check size={14} /> : <Copy size={13} />}
    </button>
  );
}
export const entries = (c: Campaign) =>
  c.events.flatMap((event) => (event.repair ? [{ ...event, repair: event.repair }] : []));
export function eventTitle(e: Entry) {
  if (e.observation) return `${e.observation.scenario} · ${scenarioNames[e.observation.scenario]}`;
  if (e.kind === 'checkpoint') return `Checkpoint · ${e.step ?? 'saved'}`;
  return [label(e.kind), e.scenario ?? e.focus].filter(Boolean).join(' · ');
}
export function Comparison({ before, after }: { before: Sample; after?: Sample | undefined }) {
  const columns = [
    ['bookings', 'Bookings'],
    ['payments', 'Charges'],
    ['paid', 'Paid'],
    ['refunded', 'Refunded'],
    ['available', 'Seats left'],
    ['confirmations', 'Confirmations'],
  ] as const;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Ledger</th>
            <th>Expected</th>
            <th>Baseline</th>
            <th>Candidate</th>
          </tr>
        </thead>
        <tbody>
          {columns.map(([key, name]) => (
            <tr key={key}>
              <td>{name}</td>
              {[before.expected, before.observed, after?.observed].map((record, i) => {
                const n = record?.[key] ?? null;
                const color =
                  n === null || !i ? '' : n !== before.expected[key] ? 'red' : i === 2 ? 'green' : '';
                return (
                  <td key={i} className={color}>
                    {key === 'paid' || key === 'refunded' ? money(n) : (n ?? '—')}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function matching(c: Campaign, e: Entry, revision?: string | null) {
  return c.events.filter(
    (item) =>
      item.run === e.run &&
      item.agent === 'skeptic' &&
      item.observation &&
      item.observation.reproduce === e.observation?.reproduce &&
      (!revision || item.observation.revision === revision),
  );
}
