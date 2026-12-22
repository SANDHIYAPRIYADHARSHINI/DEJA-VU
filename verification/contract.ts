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

export type Parameters = ReturnType<typeof canonical>;

export function canonical(id: Scenario) {
  return { capacity: scenarioCapacity(id), retries: ['SC-002', 'SC-003', 'SC-007'].includes(id) ? 1 : 0,
    delayMs: 0, restarts: Number(id === 'SC-003'), concurrent: id === 'SC-004' ? 2 : 1,
    purchases: id === 'SC-005' ? 2 : 1, cancellations: id === 'SC-006' ? 2 : 0, conflicts: Number(id === 'SC-008') };
}

export function validate(id: Scenario, seed: number, params: Parameters) {
  const defaults = canonical(id);
  const limits = { capacity: 32, retries: 6, delayMs: 1500, restarts: 3, concurrent: 8, purchases: 8,
    cancellations: 8, conflicts: 5 };
  if (!scenarios.includes(id) || !Number.isSafeInteger(seed) || seed < 0 || seed >= 0x80000000 ||
      !params || typeof params !== 'object' || Object.keys(params).length !== Object.keys(defaults).length) {
    throw new Error('Invalid scenario configuration');
  }
  for (const name of Object.keys(defaults) as (keyof Parameters)[]) {
    const low = name === 'capacity' ? 1 : defaults[name];
    const fixed = name !== 'capacity' && !(name === 'delayMs' && id === 'SC-007') &&
      (low === 0 || (low === 1 && ['concurrent', 'purchases'].includes(name)));
    if (!Object.hasOwn(params, name) || !Number.isSafeInteger(params[name]) || params[name] < low ||
        params[name] > (fixed ? low : limits[name])) throw new Error(`Invalid ${name}`);
  }
  if (params.restarts > params.retries || params.purchases > params.capacity ||
      (id === 'SC-004' && params.concurrent <= params.capacity)) throw new Error('Invalid scenario bounds');
}

export function encode(params: Parameters) {
  return Buffer.from(JSON.stringify(params)).toString('base64url');
}

export function plan(scenarioId: Scenario, seed: number, parameters = canonical(scenarioId)) {
  validate(scenarioId, seed, parameters);
  const first: Purchase = { requestId: `request-${seed}-1`, customerId: `student-${seed}`, eventId: contract.eventId };
  const race = scenarioId === 'SC-004';
  const conflict = scenarioId === 'SC-008';
  const second = { ...first, requestId: conflict ? first.requestId : `request-${seed}-2`,
    customerId: race || conflict ? `other-${seed}` : first.customerId };
  const { capacity, concurrent, purchases, conflicts } = parameters;
  const count = race ? concurrent : conflict ? 1 + conflicts : purchases;
  const requests = Array.from({ length: count }, (_, i) => {
    if (!i) return first;
    if (i === 1) return second;
    return { ...second, requestId: conflict ? first.requestId : `request-${seed}-${i + 1}`,
      customerId: race || conflict ? `other-${seed}-${i}` : first.customerId };
  });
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
  return { scenarioId, first, second, requests, expected, parameters };
}

export type Plan = ReturnType<typeof plan>;
