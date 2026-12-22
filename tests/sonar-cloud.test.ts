import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { frameworkGate } from '../src/integrations/sonar-cloud.ts';

const project = 'SANDHIYAPRIYADHARSHINI_DEJA-VU';
const revision = 'abcde01234'.repeat(4);
const key = 'AU-TpxcA_iU5OvuD2FL1';
const analysis = { key, revision };
const search = { paging: { pageIndex: 1, pageSize: 1, total: 32 }, analyses: [analysis] };
const token = 'fixture-token';
const request = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubGlobal('fetch', request.mockReset());
  vi.stubEnv('SONAR_TOKEN', undefined);
  vi.stubEnv('SONAR_PROJECT_KEY', 'not-the-framework');
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test.each([['OK', 'passed'], ['ERROR', 'failed']])('binds %s to the latest main analysis ID, not a moving branch', async (status, gate) => {
  request.mockResolvedValueOnce(Response.json(search)).mockResolvedValueOnce(Response.json({ projectStatus: { status } }));
  const result = await frameworkGate();
  expect(result).toEqual({ project, branch: 'main', revision, analysisId: key, gate, limitation: null });
  expect(request.mock.calls.map(([url]) => String(url))).toEqual([
    `https://sonarcloud.io/api/project_analyses/search?project=${project}&branch=main&p=1&ps=1`,
    `https://sonarcloud.io/api/qualitygates/project_status?analysisId=${key}`,
  ]);
  for (const [, init] of request.mock.calls) {
    expect(init).toMatchObject({ method: 'GET', redirect: 'manual', signal: expect.any(AbortSignal) });
    expect(new Headers(init?.headers).has('Authorization')).toBe(false);
  }
});

test('sends the optional token only by header and never publishes errors or sensitive response fields', async () => {
  vi.stubEnv('SONAR_TOKEN', token);
  request.mockResolvedValueOnce(Response.json({ ...search, extra: token }))
    .mockResolvedValueOnce(new Response(token, { status: 403, statusText: token }));
  const result = await frameworkGate();
  expect(result).toMatchObject({ revision, analysisId: key, gate: 'unknown', limitation: expect.stringContaining('quality gate: HTTP 403 with SONAR_TOKEN') });
  expect(JSON.stringify(result)).not.toContain(token);
  for (const [url, init] of request.mock.calls) {
    expect(String(url)).not.toContain(token);
    expect(new Headers(init?.headers).get('Authorization')).toBe(`Bearer ${token}`);
  }
});

test('never follows redirects or publishes Location', async () => {
  vi.stubEnv('SONAR_TOKEN', token);
  request.mockResolvedValueOnce(Response.redirect(`https://example.invalid/${token}`, 307));
  const result = await frameworkGate();
  expect(result).toMatchObject({ gate: 'unknown', revision: null, limitation: expect.stringContaining('redirect refused (HTTP 307)') });
  expect(JSON.stringify(result)).not.toContain(token);
  expect(request).toHaveBeenCalledTimes(1);
});

test.each([
  [{ analyses: [] }, 'no analysis found'],
  [{ analyses: [analysis, analysis] }, 'exactly one analysis'],
  [{ ...search, paging: { pageIndex: 2, pageSize: 1 } }, 'unexpected analysis page'],
  [{ ...search, projectKey: 'another' }, 'project or branch mismatch'],
  [{ analyses: [{ ...analysis, branch: 'dev' }] }, 'project or branch mismatch'],
  [{ analyses: [{ key }] }, 'Git revision'],
  [{ analyses: [{ key, revision: 'abcdef1' }] }, 'Git revision'],
  [{ analyses: [{ key: 'x&projectKey=other', revision }] }, 'analysis key'],
  [{ analyses: [{ key: token, revision }] }, 'analysis key'],
  [{ ...search, errors: [{ msg: token }] }, 'API returned errors'],
] as const)('rejects unusable analysis evidence (%#)', async (body, reason) => {
  vi.stubEnv('SONAR_TOKEN', token);
  request.mockResolvedValueOnce(Response.json(body));
  const result = await frameworkGate();
  expect(result).toMatchObject({ gate: 'unknown', limitation: expect.stringContaining(reason) });
  expect(JSON.stringify(result)).not.toContain(token);
  expect(request).toHaveBeenCalledTimes(1);
});

test.each([
  [{ status: 'NONE' }, 'NONE'], [{ status: 'WARN' }, 'WARN'], [{ status: token }, 'unrecognized'],
  [{ status: 'OK', analysisId: 'newer' }, 'analysis ID mismatch'],
  [{ status: ['OK'] }, 'unrecognized'], [null, 'expected a JSON object'],
] as const)('keeps the known revision but fails closed on inconclusive gates (%#)', async (projectStatus, reason) => {
  request.mockResolvedValueOnce(Response.json(search)).mockResolvedValueOnce(Response.json({ projectStatus }));
  const result = await frameworkGate();
  expect(result).toMatchObject({ revision, analysisId: key, gate: 'unknown', limitation: expect.stringContaining(reason) });
  expect(JSON.stringify(result)).not.toContain(token);
});

test.each([
  [new Response(token, { status: 401 }), 'HTTP 401 without SONAR_TOKEN'],
  [new Response(JSON.stringify(search)), 'expected application/json'],
  [new Response(token, { headers: { 'Content-Type': 'application/json' } }), 'invalid JSON'],
  [Response.json({ ...search, payload: 'x'.repeat(256 * 1024) }), 'response exceeds'],
] as const)('rejects unsafe HTTP responses (%#)', async (response, reason) => {
  request.mockResolvedValueOnce(response);
  const result = await frameworkGate();
  expect(result).toMatchObject({ gate: 'unknown', revision: null, limitation: expect.stringContaining(reason) });
  expect(JSON.stringify(result)).not.toContain(token);
});

test.each([['ENOTFOUND', 'network error (ENOTFOUND)'], [token, 'network or response read failed']])('only reports known network codes (%#)', async (code, reason) => {
  vi.stubEnv('SONAR_TOKEN', token);
  request.mockRejectedValueOnce(new Error(token, { cause: { code } }));
  const result = await frameworkGate();
  expect(result).toMatchObject({ gate: 'unknown', revision: null, limitation: expect.stringContaining(reason) });
  expect(JSON.stringify(result)).not.toContain(token);
});

test('uses one timeout budget across both requests, preserving the revision on gate timeout', async () => {
  const controller = new AbortController();
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(controller.signal);
  request.mockResolvedValueOnce(Response.json(search)).mockImplementationOnce(async () => {
    controller.abort();
    throw controller.signal.reason;
  });
  const result = await frameworkGate(1234);
  expect(result).toMatchObject({ revision, gate: 'unknown', limitation: expect.stringContaining('quality gate: timed out after 1234 ms') });
  expect(timeout).toHaveBeenCalledExactlyOnceWith(1234);
  for (const [, init] of request.mock.calls) expect(init?.signal).toBe(controller.signal);
});
