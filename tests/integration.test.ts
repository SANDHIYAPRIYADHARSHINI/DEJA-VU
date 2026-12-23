import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { candidateGate, project, type CandidateGate } from '../src/integrations/sonar-cloud.ts';
import { correction, release, type Approval, type Verification } from '../phase3/integration/release.ts';
import { verified } from '../phase3/files.ts';
import { contract, scenarios } from '../verification/contract.ts';
import type { Evidence } from '../phase3/skeptic.ts';

const candidate = { branch: `branch-dv-${'b'.repeat(32)}`, revision: 'a'.repeat(40), created: '2026-01-01T01:02:03Z' };
const analysis = { key: 'abc123', revision: candidate.revision, date: '2026-01-02T01:02:03Z' };
const search = { analyses: [analysis] };
const request = vi.fn<typeof fetch>();
const finding = { component: `${project}:sample-app/store.ts`, rule: 'typescript:S123', line: 100, message: 'Simplify this expression' };
function responses(...pages: unknown[]) {
  for (const page of pages) request.mockResolvedValueOnce(page instanceof Response ? page : Response.json(page));
}

beforeEach(() => {
  vi.stubGlobal('fetch', request.mockReset());
  vi.stubEnv('SONAR_TOKEN', undefined);
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

test('a failed exact gate returns only scoped, bounded findings; no writes or framework fallbacks', async () => {
  responses(search, { projectStatus: { status: 'ERROR' } }, { issues: [finding, { ...finding, component: 'other' }] }, search);
  const gate = await candidateGate(candidate);
  expect(gate).toMatchObject({ status: 'failed', analysisId: analysis.key, revision: candidate.revision });
  expect(gate.findings).toHaveLength(1);
  expect(correction(1, candidate, gate)[0]).toContain('typescript:S123');
  expect(correction(2, candidate, gate)[0]).toContain(analysis.key);
  for (const n of [0, 3, 4]) expect(correction(n, candidate, gate)).toEqual([]);
  expect(correction(1, candidate, { ...gate, findings: [] })).toEqual([]);
  expect(correction(1, candidate, { ...gate, branch: 'main' })).toEqual([]);
  for (const [url, options] of request.mock.calls) {
    expect(options).toMatchObject({ method: 'GET', redirect: 'manual' });
    expect(String(url)).toMatch(new RegExp(`branch=${candidate.branch}|analysisId=${analysis.key}`));
  }
});

test.each([
  ['pending', { analyses: [] }],
  ['unavailable', new Response(null, { status: 403 })],
  ['unavailable', new Response(null, { status: 404 })],
  ['mismatched', { analyses: [{ ...analysis, branch: 'main' }] }],
  ['mismatched', { analyses: [{ ...analysis, revision: 'f'.repeat(40) }] }],
  ['stale', { analyses: [{ ...analysis, date: '2025-01-01' }] }],
] as const)('fails closed on %s candidate evidence (%#)', async (status, page) => {
  responses(page);
  const gate = await candidateGate(candidate);
  expect(gate.status).toBe(status);
  expect(request).toHaveBeenCalledTimes(1);
  expect(correction(1, candidate, gate)).toEqual([]);
});

test('a main branch, conflicting analysis id or moving issue snapshot can never approve a candidate', async () => {
  expect((await candidateGate({ ...candidate, branch: 'main' })).status).toBe('mismatched');
  expect(request).not.toHaveBeenCalled();
  responses(search, { projectStatus: { status: 'OK', analysisId: 'other' } });
  expect((await candidateGate(candidate)).status).toBe('mismatched');
  responses(search, { projectStatus: { status: 'OK' } }, { issues: [] }, { analyses: [{ ...analysis, key: 'new' }] });
  expect((await candidateGate(candidate)).status).toBe('stale');
});

const pr = { key: '23', branch: candidate.branch, base: 'main', target: 'main',
  url: 'https://github.com/SANDHIYAPRIYADHARSHINI/DEJA-VU/pull/23', analysisDate: analysis.date,
  status: { qualityGateStatus: 'OK' }, commit: { sha: candidate.revision } };
const list = { pullRequests: [pr] };

test('automatic analysis binds both PR snapshots to the analyzed SHA; PR ID is not an analysis ID', async () => {
  responses(list, { projectStatus: { status: 'OK' } }, { issues: [] }, list);
  const gate = await candidateGate(candidate, true);
  expect(gate).toMatchObject({ status: 'passed', revision: candidate.revision, pullRequest: '23', analysisId: null });
  expect(request.mock.calls[1]![0]).toContain(`projectKey=${project}&pullRequest=23`);
  expect(request.mock.calls[2]![0]).toContain('pullRequest=23');
  const approval: Approval = { kind: 'release', revision: candidate.revision, analysisId: null,
    pullRequest: '23', analyzed: gate.analyzed!, decided: new Date().toISOString() };
  expect(release(local(), gate, approval).eligible).toBe(true);
  expect(release(local(), gate, { ...approval, pullRequest: '24' }).eligible).toBe(false);
  expect(release(local(), gate, { ...approval, analyzed: candidate.created }).eligible).toBe(false);
  expect(release(local(), { ...gate, pullRequest: 'invalid' }, approval).eligible).toBe(false);
});

test('only stable, scoped PR failures feed Tirion; a moving PR never does', async () => {
  const failed = { pullRequests: [{ ...pr, status: { qualityGateStatus: 'ERROR' } }] };
  const failure = { projectStatus: { status: 'ERROR' } };
  responses(failed, failure, { issues: [finding] }, failed, failed, failure, { issues: [finding] }, list);
  const gate = await candidateGate(candidate, true);
  expect(correction(1, candidate, gate)[0]).toContain('PR-23-');
  expect(correction(3, candidate, gate)).toEqual([]);
  const stale = await candidateGate(candidate, true);
  expect(stale.status).toBe('stale');
  expect(correction(1, candidate, stale)).toEqual([]);
});

test.each([
  ['mismatched', { commit: { sha: 'd'.repeat(40) } }], ['unavailable', { commit: null }],
  ['mismatched', { url: 'https://example.org/pull/23' }], ['mismatched', { base: 'dev' }],
  ['pending', { status: { qualityGateStatus: 'PENDING' } }], ['stale', { analysisDate: '2020-01-01' }],
] as const)('PR fails closed: %s (%#)', async (status, fields) => {
  responses({ pullRequests: [{ ...pr, ...fields }] });
  expect((await candidateGate(candidate, true)).status).toBe(status);
  expect(request).toHaveBeenCalledTimes(1);
});

function local(): Verification {
  const source = `sha256:${'d'.repeat(64)}`;
  return { candidate, scope: true,
    attempt: { status: 'proposed', modelSteps: 1, exitCode: 0, diagnostic: [], durationMs: 123,
      changedFiles: ['sample-app/store.ts'], baselineRevision: verified, patchDigest: source,
      responseDigest: source, candidateRevision: source, proposalJson: 'fixture' },
    verdict: { outcome: 'ACCEPTED_LOCALLY', reasons: [], sonarGate: 'pending', mergeEligible: false,
      results: scenarios.map(scenarioId => ({ scenarioId, seed: 42, harnessPassed: true, outcome: 'passed',
        violatedInvariants: [], observed: {}, contractId: contract.id, applicationRevision: source } as unknown as Evidence)),
      regressions: { passed: true, typecheck: true, tests: 10, durationMs: 300 } },
  };
}

test('eligibility requires every check and a fresh explicit release approval for this SHA and analysis', async () => {
  responses(search, { projectStatus: { status: 'OK' } }, { issues: [] }, search);
  const gate = await candidateGate(candidate);
  const approval: Approval = { kind: 'release', revision: candidate.revision, analysisId: analysis.key, decided: new Date().toISOString() };
  expect(release(local(), gate, approval)).toEqual({ eligible: true, missing: [] });
  expect(release(local(), gate).eligible).toBe(false);
  for (const change of [{ kind: 'approve' }, { revision: 'b'.repeat(40) }, { analysisId: 'new' }, { decided: '2025-01-01' }])
    expect(release(local(), gate, { ...approval, ...change } as Approval).eligible).toBe(false);
  for (const change of [{ status: 'failed' }, { status: 'pending' }, { status: 'unavailable' }, { branch: 'main' },
    { revision: 'e'.repeat(40) }, { project: 'other' }, { checked: '2025-01-01' }])
    expect(release(local(), { ...gate, ...change } as CandidateGate, approval).eligible).toBe(false);
  for (const change of [
    (v: Verification) => { v.scope = false; },
    (v: Verification) => { v.attempt.modelSteps = 0; },
    (v: Verification) => { v.verdict.results.pop(); },
    (v: Verification) => { v.verdict.regressions!.passed = false; },
    (v: Verification) => { v.verdict.regressions!.typecheck = false; },
  ]) {
    const v = local();
    change(v);
    expect(release(v, gate, approval).eligible).toBe(false);
  }
});
