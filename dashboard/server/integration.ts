import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { directory, read, regular, uuid } from '../../phase3/files.ts';

// Independent receipt. Never read proposals, private findings, journals or Discord state here.
const time = z.iso.datetime();
const sha = z.string().regex(/^[0-9a-f]{40}$/);
const digest = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const round = z.strictObject({
  origin: z.enum(['fresh', 'reused']),
  source: z.uuidv4().nullable(),
  finished: time,
  proposal: z.enum(['proposed', 'invalid', 'unavailable', 'unsafe', 'uncertain']),
  patch: digest.nullable(),
  response: digest.nullable(),
  local: z.enum(['ACCEPTED_LOCALLY', 'BLOCKED', 'REJECTED', 'REQUIRES_HUMAN_REVIEW']),
  scenarios: z.int().min(0).max(8),
  tests: z.int().nonnegative().nullable(),
  regression: z.boolean().nullable(),
  typecheck: z.boolean().nullable(),
  revision: sha.nullable(),
  remote: z.enum(['passed', 'failed', 'unavailable', 'mismatched', 'stale', 'pending']).nullable(),
  analysis: z.uuid().nullable(),
  observed: sha.nullable(),
  pullRequest: z
    .string()
    .regex(/^[1-9]\d{0,9}$/)
    .nullable()
    .optional(),
  analyzed: time.nullable().optional(),
  http: z.int().min(300).max(599).nullable().optional(),
  checked: time.nullable(),
  findings: z.int().min(0).max(8),
});
const receipt = z
  .strictObject({
    id: z.uuidv4(),
    base: sha,
    started: time,
    updated: time,
    incident: z
      .string()
      .regex(/^INC-[a-f0-9]{16}$/)
      .nullable(),
    violations: z.int().min(0).max(8),
    scoutModel: z.boolean(),
    rounds: z.array(round).max(3),
    state: z.enum(['host-required', 'investigate', 'exhausted', 'review', 'cloud-blocked', 'eligible']),
    missing: z
      .array(
        z.enum([
          'Tirion provenance',
          'Scenario checks',
          'Regression suite',
          'Typecheck',
          'Scope and source',
          'Exact candidate gate',
          'Release approval',
        ]),
      )
      .max(7),
    approved: time.nullable(),
  })
  .refine((r) => {
    const final = r.rounds.at(-1);
    if (Date.parse(r.updated) < Date.parse(r.started)) return false;
    for (const a of r.rounds) {
      if ((a.origin === 'reused') !== !!a.source) return false;
      if (
        a.revision &&
        (!a.patch ||
          !a.response ||
          a.local !== 'ACCEPTED_LOCALLY' ||
          a.scenarios !== 8 ||
          !a.tests ||
          !a.regression ||
          !a.typecheck ||
          a.proposal !== 'proposed')
      )
        return false;
      if (
        a.remote === 'passed' &&
        ((!a.analysis && !a.pullRequest) ||
          !a.analyzed ||
          !a.checked ||
          !a.revision ||
          a.observed !== a.revision ||
          a.http)
      )
        return false;
    }
    if (r.state === 'eligible')
      return (
        !!r.approved &&
        !r.missing.length &&
        !!r.incident &&
        final?.remote === 'passed' &&
        Date.parse(r.approved) >= Date.parse(final.analyzed!) &&
        Date.parse(r.approved) <= Date.parse(r.updated) &&
        Date.parse(r.updated) >= Date.parse(final.checked!) &&
        Date.parse(r.updated) - Date.parse(final.checked!) <= 300000
      );
    return !r.approved && r.missing.length > 0;
  });
export const integrationSchema = receipt
  .safeExtend({ comparison: receipt.optional() })
  .refine(
    (r) =>
      !r.comparison ||
      (r.comparison.id !== r.id &&
        r.comparison.base === r.base &&
        r.comparison.incident === r.incident &&
        r.comparison.rounds[0]?.origin !== r.rounds[0]?.origin),
  );
export type Integration = z.infer<typeof integrationSchema>;

// Only read strict standalone summaries. Pair the latest fresh and reuse runs for
// the same incident and base; never splice their stages into one success story.
function comparison(runs: string, current: z.infer<typeof receipt>) {
  if (!current.incident || !current.rounds.length) return undefined;
  const base = directory(join(runs, 'autonomous'));
  let match: z.infer<typeof receipt> | undefined;
  for (const id of readdirSync(base)) {
    if (id === current.id || !uuid.test(id)) continue;
    const file = join(directory(join(base, id)), 'integration-result.json');
    if (!regular(file, true)) continue;
    const run = receipt.parse(JSON.parse(read(file)));
    if (
      run.id !== id ||
      run.base !== current.base ||
      run.incident !== current.incident ||
      !run.rounds.length ||
      run.rounds[0]?.origin === current.rounds[0]?.origin
    )
      continue;
    if (!match || run.updated > match.updated) match = run;
  }
  return match;
}

export function latestIntegration(runs: string) {
  const folder = join(runs, 'integration');
  try {
    const file = join(directory(folder), 'latest.json');
    if (!regular(file, true)) return undefined;
    const current = receipt.parse(JSON.parse(read(file)));
    const other = comparison(runs, current);
    return integrationSchema.parse(other ? { ...current, comparison: other } : current);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}
