import { isDeepStrictEqual } from 'node:util';
import { contract, type Plan } from './contract.ts';
import type { State } from './state.ts';

export interface Reply {
  requestId: string;
  status: number;
  body: Record<string, unknown>;
}

function ledgerViolations({ expected }: Plan, state: State) {
  const { inventory, bookings, payments, refunds, confirmations } = state.rows;
  const violations: string[] = [];
  if (inventory.length !== 1 || inventory[0]?.eventId !== contract.eventId ||
      state.capacity !== expected.capacity || state.available !== expected.available ||
      Number(state.available) < contract.invariants.inventory.minimum || state.pricePaise !== expected.pricePaise) {
    violations.push('inventory');
  }
  if (state.payments !== expected.payments || state.paidPaise !== expected.paidPaise) violations.push('paidTotal');
  if (state.payments !== bookings.length * contract.invariants.onePayment.count || bookings.some(b =>
    b.amountPaise !== expected.pricePaise || payments.filter(p => p.bookingId === b.id &&
      p.amountPaise === expected.pricePaise).length !== contract.invariants.onePayment.count)) violations.push('onePayment');
  if (state.refunds !== expected.refunds || state.refundedPaise !== expected.refundedPaise || bookings.some(b =>
    b.status !== expected.status || refunds.filter(r => r.bookingId === b.id &&
      r.amountPaise === expected.pricePaise).length !== Number(b.status === 'cancelled'))) violations.push('cancellation');
  if (state.confirmations !== expected.confirmations || bookings.some(b =>
    confirmations.filter(c => c.bookingId === b.id).length !== contract.invariants.confirmation.perBooking)) {
    violations.push('confirmation');
  }
  return violations;
}

function validBookings(plan: Plan, state: State) {
  const rows = state.rows.bookings;
  const eligible = plan.scenarioId === 'SC-008' ? [plan.first] : plan.requests;
  return rows.length === plan.expected.bookings && new Set(rows.map(b => b.requestId)).size === rows.length &&
    rows.every(b => eligible.some(r => b.requestId === r.requestId && b.customerId === r.customerId &&
      b.eventId === r.eventId));
}

function matchesBooking(reply: Reply, state: State, status: string) {
  const { body, requestId } = reply;
  return contract.invariants.bookingResponse.success.includes(reply.status) && body.status === status &&
    body.requestId === requestId && state.rows.bookings.some(b => b.id === body.id && b.requestId === requestId &&
      b.customerId === body.customerId && b.eventId === body.eventId && b.amountPaise === body.amountPaise);
}

function privateConflict(plan: Plan, state: State, replies: Reply[]) {
  const [initial, ...conflicts] = replies;
  if (conflicts.length !== plan.parameters.conflicts || !initial || !matchesBooking(initial, state, 'confirmed')) return false;
  // The API currently has one generic 409 path. Never accept booking data,
  // even alongside an error or when the ledger itself is unchanged.
  return conflicts.every(({ body, requestId, status }) => requestId === plan.second.requestId &&
    status === contract.invariants.requestConflict.status && Object.keys(body).length === 1 && typeof body.error === 'string' &&
    ['request_conflict', 'request_id_conflict', 'idempotency_conflict', 'conflict', 'sold_out'].includes(body.error));
}

function validResponses(plan: Plan, state: State, replies: Reply[]) {
  if (plan.scenarioId === 'SC-008') return privateConflict(plan, state, replies);
  const successes = replies.filter(reply => matchesBooking(reply, state, 'confirmed'));
  if (plan.scenarioId === 'SC-004') {
    const rejected = replies.filter(r => r.status === contract.invariants.bookingResponse.soldOut && r.body.error === 'sold_out');
    return successes.length === plan.expected.bookings && rejected.length === plan.requests.length - successes.length &&
      replies.length === plan.requests.length && replies.every((r, i) => r.requestId === plan.requests[i]?.requestId);
  }
  const count = plan.parameters.purchases + plan.parameters.retries - Number(plan.scenarioId === 'SC-003');
  return replies.length === count && successes.length === count && replies.every((r, i) =>
    r.requestId === (plan.requests[i] ?? plan.first).requestId);
}

function validCancellations(replies: Reply[], state: State, count: number) {
  return replies.length === count + 1 && replies.slice(1).every(reply =>
    reply.body.id === replies[0]?.body.id && matchesBooking(reply, state, 'cancelled'));
}

function validCheckpoint(plan: Plan, checkpoint?: State) {
  return checkpoint && validBookings(plan, checkpoint) && ledgerViolations(plan, checkpoint).length === 0;
}

export function verify(plan: Plan, state: State, replies: Reply[], checkpoint?: State) {
  const violations = new Set(ledgerViolations(plan, state));
  const { scenarioId } = plan;
  const booked = validBookings(plan, state);
  const purchases = scenarioId === 'SC-006' ? replies.slice(0, 1) : replies;
  const successful = validResponses(plan, state, purchases);
  if (!booked) violations.add('oneBooking');
  if (!successful) violations.add('bookingResponse');
  if (scenarioId === 'SC-005' && (!successful || !booked)) violations.add('subsequentBooking');
  if (scenarioId === 'SC-006' && !validCancellations(replies, state, plan.parameters.cancellations)) violations.add('cancellation');
  if (scenarioId === 'SC-008' && (!successful || !booked || !validCheckpoint(plan, checkpoint) ||
      !isDeepStrictEqual(JSON.parse(JSON.stringify(checkpoint)), JSON.parse(JSON.stringify(state))))) {
    violations.add('requestConflict');
  }
  if (['SC-003', 'SC-007'].includes(scenarioId) && !validCheckpoint(plan, checkpoint)) violations.add('commitCheckpoint');
  const original = checkpoint?.rows.bookings[0]?.id ?? replies[0]?.body.id;
  if (['SC-002', 'SC-003', 'SC-007'].includes(scenarioId) &&
      (!successful || replies.some(reply => reply.body.id !== original))) violations.add('identicalRetry');
  return [...violations];
}
