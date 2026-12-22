import type { Evidence } from '../skeptic.ts';
import { configuration } from './memory.ts';

// Keep the full HTTP trace and all ledger rows at the booking reference.
export function observation(e: Evidence) {
  const { bookings, payments, paidPaise, refunds, refundedPaise, confirmations, available } = e.observed ?? {};
  return { ...configuration(e), bookingRun: e.runId, applicationRevision: e.applicationRevision, outcome: e.outcome,
    measuredMs: e.durationMs, expected: e.expected, observed: e.observed ?
      { bookings, payments, paidPaise, refunds, refundedPaise, confirmations, available } : null,
    violatedInvariants: e.violatedInvariants };
}
