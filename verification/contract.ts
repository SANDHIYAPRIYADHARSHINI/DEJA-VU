import { readFileSync } from 'node:fs';

// JSON syntax is a subset of YAML 1.2. Keep the oracle independent of the application.
interface Contract {
  id: string;
  eventId: string;
  currency: string;
  pricePaise: number;
  capacity: number;
  invariants: {
    oneBooking: { perAcceptedRequest: number };
    onePayment: { count: number };
    inventory: { minimum: number };
    bookingResponse: { success: number[]; soldOut: number };
    requestConflict: { status: number; discloseBooking: boolean; preserveState: boolean };
    cancellation: { refundsPerCancelledBooking: number; seatsRestored: number };
    confirmation: { perBooking: number; perAcceptedRequest: number };
  };
}

export const contract: Contract = JSON.parse(readFileSync(new URL('../contracts/booking.yaml', import.meta.url), 'utf8'));
const rules = contract.invariants;
if (contract.id !== 'college-fest-v2' || rules.requestConflict.status !== 409 ||
    rules.requestConflict.discloseBooking !== false || rules.requestConflict.preserveState !== true || contract.currency !== 'INR' || contract.pricePaise !== 50000 ||
    !Number.isSafeInteger(contract.capacity) || contract.capacity < 2 || typeof contract.eventId !== 'string') {
  throw new Error('Unsupported booking contract');
}

export const scenarios = ['SC-001', 'SC-002', 'SC-003', 'SC-004', 'SC-005', 'SC-006', 'SC-007', 'SC-008'] as const;
export type Scenario = typeof scenarios[number];
export interface Purchase { requestId: string; customerId: string; eventId: string }

export function scenarioCapacity(id: Scenario) {
  return id === 'SC-004' ? 1 : contract.capacity;
}

export function plan(scenarioId: Scenario, seed: number) {
  const first: Purchase = { requestId: `request-${seed}-1`, customerId: `student-${seed}`, eventId: contract.eventId };
  const race = scenarioId === 'SC-004';
  const conflict = scenarioId === 'SC-008';
  const second = { ...first, requestId: conflict ? first.requestId : `request-${seed}-2`,
    customerId: race || conflict ? `other-${seed}` : first.customerId };
  const requests = race || conflict || scenarioId === 'SC-005' ? [first, second] : [first];
  const capacity = scenarioCapacity(scenarioId);
  const accepted = conflict ? 1 : Math.min(requests.length, capacity);
  const bookings = accepted * rules.oneBooking.perAcceptedRequest;
  const payments = bookings * rules.onePayment.count;
  const cancelled = scenarioId === 'SC-006' ? 1 : 0;
  const refunds = cancelled * rules.cancellation.refundsPerCancelledBooking;
  const { pricePaise } = contract;
  const expected = {
    capacity, available: capacity - bookings + cancelled * rules.cancellation.seatsRestored,
    pricePaise, bookings, payments, paidPaise: accepted * pricePaise,
    refunds, refundedPaise: refunds * pricePaise, confirmations: accepted * rules.confirmation.perAcceptedRequest,
    status: cancelled ? 'cancelled' : 'confirmed',
    ...(conflict && { conflictStatus: rules.requestConflict.status, discloseBooking: false, preserveState: true }),
  };
  return { scenarioId, first, second, requests, expected };
}

export type Plan = ReturnType<typeof plan>;
