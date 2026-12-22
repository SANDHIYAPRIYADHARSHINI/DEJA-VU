import { canonical, scenarios, validate, type Scenario } from '../../verification/contract.ts';
import type { Configuration } from '../skeptic.ts';

export function variation(scenarioId: Scenario, seed: number): Configuration {
  let state = seed;
  function draw(n: number) {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return Math.floor(state * n / 0x100000000);
  }
  const p = canonical(scenarioId);
  p.capacity = 2 + draw(15);
  if (p.retries) p.retries = 2 + draw(5);
  switch (scenarioId) {
    case 'SC-003': p.restarts = 1 + draw(Math.min(3, p.retries)); break;
    case 'SC-004':
      p.concurrent = 3 + draw(6);
      p.capacity = 1 + draw(p.concurrent - 1);
      break;
    case 'SC-005': p.purchases = 2 + draw(Math.min(p.capacity, 8) - 1); break;
    case 'SC-006': p.cancellations = 3 + draw(6); break;
    case 'SC-007': p.delayMs = 25 + draw(976); break;
    case 'SC-008': p.conflicts = 2 + draw(4); break;
  }
  validate(scenarioId, seed, p);
  return { scenarioId, seed, parameters: p };
}

// The first pass retains Phase 3's control group. Every subsequent pass
// covers the full contract, rotating the highest-risk previously failing case.
export function schedule(seed: number, iteration: number, risks: Scenario[], recommendation?: string | null) {
  validate('SC-001', seed, canonical('SC-001'));
  if (!Number.isSafeInteger(iteration) || iteration < 0) throw new Error('Invalid iteration');
  const suggested = scenarios.find(id => recommendation?.includes(id));
  const focus = risks.length ? risks[iteration % risks.length]! : suggested ?? scenarios[iteration % scenarios.length]!;
  const order = [focus, ...scenarios.filter(id => id !== focus)];
  const configurations: Configuration[] = order.map((scenarioId, i) => iteration === 0 ? { scenarioId, seed: 42 } :
    variation(scenarioId, (seed + Math.imul(iteration * scenarios.length + i, 0x9e3779b1)) & 0x7fffffff));
  return { focus, configurations, reason: risks.length ? 'Prior incident coverage' : suggested ? 'Gemma recommendation' : 'Contract coverage' };
}
