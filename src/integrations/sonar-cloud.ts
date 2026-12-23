export const project = 'SANDHIYAPRIYADHARSHINI_DEJA-VU';
const branch = 'main';
const api = 'https://sonarcloud.io/api';
const maxBytes = 256 * 1024;

export interface FrameworkGate {
  project: string;
  branch: 'main';
  revision: string | null;
  analysisId: string | null;
  gate: 'passed' | 'failed' | 'unknown';
  limitation: string | null;
}

// Only these local diagnostics, never response bodies or fetch errors, may reach a report.
class Limitation extends Error {}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Limitation('expected a JSON object');
  }
  return value as Record<string, unknown>;
}

async function readJson(response: Response) {
  if (response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    throw new Limitation('expected application/json');
  }
  if (!response.body) throw new Limitation('empty response');
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > maxBytes) throw new Limitation(`response exceeds ${maxBytes} bytes`);
    chunks.push(chunk);
  }
  let data: unknown;
  try {
    data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  } catch {
    throw new Limitation('invalid JSON');
  }
  return object(data);
}

// The API normally omits scope echoes. Reject contradictory metadata when supplied.
function checkScope(data: Record<string, unknown>, analysisId?: string, expectedBranch = branch) {
  if ('project' in data && data.project !== project && object(data.project).key !== project) {
    throw new Limitation('project mismatch');
  }
  if (('projectKey' in data && data.projectKey !== project) || ('branch' in data && data.branch !== expectedBranch)) {
    throw new Limitation('project or branch mismatch');
  }
  if (analysisId && 'analysisId' in data && data.analysisId !== analysisId) {
    throw new Limitation('analysis ID mismatch');
  }
  return data;
}

async function get(url: string, signal: AbortSignal, token: string, analysisId?: string, expectedBranch = branch) {
  const headers = new Headers({ Accept: 'application/json' });
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const response = await fetch(url, { method: 'GET', redirect: 'manual', headers, signal });
  try {
    if (response.redirected || (response.status >= 300 && response.status < 400)) {
      throw new Limitation(`redirect refused (HTTP ${response.status})`);
    }
    if (response.url && response.url !== url) throw new Limitation('unexpected response URL');
    if (response.status !== 200) {
      const auth = token ? 'with SONAR_TOKEN' : 'without SONAR_TOKEN';
      throw new Limitation(`HTTP ${response.status} ${auth}`);
    }
    const body = await readJson(response);
    if ('errors' in body) throw new Limitation('API returned errors');
    return checkScope(body, analysisId, expectedBranch);
  } finally {
    if (!response.bodyUsed) await response.body?.cancel();
  }
}

function latest(body: Record<string, unknown>, expectedBranch = branch) {
  if (!Array.isArray(body.analyses)) throw new Limitation('missing analyses array');
  if (body.analyses.length === 0) throw new Limitation('no analysis found');
  if (body.analyses.length !== 1) throw new Limitation('expected exactly one analysis');
  if ('paging' in body) {
    const paging = object(body.paging);
    if (paging.pageIndex !== 1 || paging.pageSize !== 1) throw new Limitation('unexpected analysis page');
  }
  return checkScope(object(body.analyses[0]), undefined, expectedBranch);
}

function safeId(value: unknown, pattern: RegExp, token: string): value is string {
  return typeof value === 'string' && pattern.test(value) && !(token && value.includes(token));
}

function qualityGate(status: unknown) {
  switch (status) {
    case 'OK': return 'passed';
    case 'ERROR': return 'failed';
    case 'NONE': throw new Limitation('no quality gate associated with this analysis (NONE)');
    case 'WARN': throw new Limitation('WARN is not a definitive pass or failure');
    default: throw new Limitation('missing or unrecognized projectStatus.status');
  }
}

function failureDetail(error: unknown) {
  if (error instanceof Limitation) return error.message;
  const cause = error instanceof Error ? error.cause : undefined;
  const code = cause && typeof cause === 'object' && 'code' in cause ? cause.code : undefined;
  const known = ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT',
    'CERT_HAS_EXPIRED', 'ERR_TLS_CERT_ALTNAME_INVALID', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE'];
  return typeof code === 'string' && known.includes(code) ? `network error (${code})` : 'network or response read failed';
}

export type Candidate = { revision: string; branch: string; created: string };
export type CandidateGate = {
  status: 'passed' | 'failed' | 'pending' | 'unavailable' | 'stale' | 'mismatched';
  revision: string | null; analysisId: string | null; analyzed: string | null;
  project: string; branch: string; checked: string; findings: string[]; limitation: string | null;
  pullRequest?: string;
};

function scopedFindings(body: Record<string, unknown>, target: Candidate, token: string, pr?: string) {
  if (!Array.isArray(body.issues)) throw new Limitation('missing issues array');
  const findings: string[] = [];
  for (const value of body.issues) {
    const issue = checkScope(object(value), undefined, target.branch);
    if ('pullRequest' in issue && String(issue.pullRequest) !== pr) throw new Limitation('issue PR mismatch');
    if (issue.component !== `${project}:sample-app/store.ts` || issue.resolution ||
        !safeId(issue.rule, /^typescript:S\d{1,8}$/, token) || !Number.isSafeInteger(issue.line) ||
        Number(issue.line) < 1 || typeof issue.message !== 'string' || (token && issue.message.includes(token))) continue;
    // Untrusted text is for the local structured proposal prompt only, never the public receipt.
    findings.push(`${issue.rule} sample-app/store.ts:${issue.line} ${JSON.stringify(issue.message.slice(0, 240))}`);
    if (findings.length === 8) break;
  }
  return findings;
}

// Automatic Analysis exposes the analyzed SHA on the PR list, not project_analyses/search.
// Never substitute the PR's persistent UUID, the branch name or a GitHub head for an analysis ID.
function pullSnapshot(page: Record<string, unknown>, target: Candidate, token: string) {
  if (!Array.isArray(page.pullRequests)) throw new Limitation('missing PR list');
  const matches = page.pullRequests.map(object).filter(p => p.branch === target.branch);
  if (!matches.length) return null;
  const p = checkScope(matches[0]!, undefined, target.branch);
  if (matches.length !== 1 || p.base !== branch || ('target' in p && p.target !== branch) ||
      !safeId(p.key, /^[1-9]\d{0,9}$/, token)) throw new Limitation('PR scope mismatch');
  if (p.url !== `https://github.com/SANDHIYAPRIYADHARSHINI/DEJA-VU/pull/${p.key}`) throw new Limitation('PR repository mismatch');
  const revision = p.commit && object(p.commit).sha;
  if (!safeId(revision, /^[a-f0-9]{40}$/, token)) throw new Limitation('missing analyzed PR revision');
  return { key: p.key, revision, date: p.analysisDate, status: object(p.status).qualityGateStatus };
}

function checkPullScope(data: Record<string, unknown>, pr: string, target: Candidate) {
  checkScope(data, undefined, target.branch);
  if (('pullRequest' in data && String(data.pullRequest) !== pr) ||
      ('revision' in data && data.revision !== target.revision)) throw new Limitation('PR evidence mismatch');
}

type Query = (path: string, id?: string) => Promise<Record<string, unknown>>;
async function pullGate(target: Candidate, result: CandidateGate, query: Query, token: string) {
  const path = `project_pull_requests/list?project=${project}`;
  const first = pullSnapshot(await query(path), target, token);
  if (!first) return false;
  result.pullRequest = first.key;
  result.revision = first.revision;
  if (first.revision !== target.revision) { result.status = 'mismatched'; return true; }
  const at = Date.parse(String(first.date));
  if (!Number.isFinite(at) || at > Date.now() + 60000 || at < Date.parse(target.created) - 1000) {
    result.status = 'stale';
    return true;
  }
  result.analyzed = new Date(at).toISOString();
  if (!first.status || first.status === 'PENDING') { result.status = 'pending'; return true; }
  const scope = `pullRequest=${first.key}`;
  const response = await query(`qualitygates/project_status?projectKey=${project}&${scope}`);
  const gate = object(response.projectStatus);
  checkPullScope(response, first.key, target);
  checkPullScope(gate, first.key, target);
  if (gate.status !== first.status) throw new Limitation('PR gate mismatch');
  const status = qualityGate(gate.status);
  const id = gate.analysisId ?? response.analysisId;
  if (id !== undefined) {
    if (!safeId(id, /^[\w-]{1,128}$/, token) || (response.analysisId && response.analysisId !== id))
      throw new Limitation('PR analysis ID mismatch');
    result.analysisId = id;
  }
  const issues = await query(`issues/search?componentKeys=${project}&${scope}&resolved=false&ps=100`);
  checkPullScope(issues, first.key, target);
  const findings = scopedFindings(issues, target, token, first.key);
  const latest = pullSnapshot(await query(path), target, token);
  if (latest?.key !== first.key || latest.revision !== first.revision || latest.date !== first.date || latest.status !== first.status) {
    result.status = 'stale';
    return true;
  }
  Object.assign(result, { status, findings, checked: new Date().toISOString() });
  return true;
}

// The external operator publishes only an explicitly reviewed commit. This reader has no submission capability.
export async function candidateGate(target: Candidate, discoverPullRequest = false): Promise<CandidateGate> {
  const result: CandidateGate = { status: 'unavailable', revision: null, analysisId: null, analyzed: null,
    project, branch: target.branch, checked: new Date().toISOString(), findings: [], limitation: null };
  const signal = AbortSignal.timeout(20000);
  const token = process.env.SONAR_TOKEN?.trim() ?? '';
  try {
    if (!/^branch-dv-[a-f0-9]{32}$/.test(target.branch) || !/^[a-f0-9]{40}$/.test(target.revision) ||
        !Number.isFinite(Date.parse(target.created))) throw new Limitation('candidate scope mismatch');
    if (token && !/^[A-Za-z0-9._~+/-]+=*$/.test(token)) throw new Limitation('invalid SONAR_TOKEN format');
    const query = (path: string, id?: string) => get(`${api}/${path}`, signal, token, id, target.branch);
    if (discoverPullRequest && await pullGate(target, result, query, token)) return result;
    const search = `project_analyses/search?project=${project}&branch=${target.branch}&p=1&ps=1`;
    const page = await query(search);
    if (Array.isArray(page.analyses) && !page.analyses.length) return { ...result, status: 'pending' };
    const a = latest(page, target.branch);
    if (!safeId(a.revision, /^[a-f0-9]{40}$/, token) || !safeId(a.key, /^[\w-]{1,128}$/, token))
      throw new Limitation('missing analysis identity');
    result.revision = a.revision;
    result.analysisId = a.key;
    if (a.revision !== target.revision) return { ...result, status: 'mismatched' };
    const at = Date.parse(String(a.date));
    if (!Number.isFinite(at) || at > Date.now() + 60000 || at < Date.parse(target.created) - 1000)
      return { ...result, status: 'stale' };
    result.analyzed = new Date(at).toISOString();
    const response = await query(`qualitygates/project_status?analysisId=${a.key}`, a.key);
    const status = checkScope(object(response.projectStatus), a.key, target.branch);
    if ('revision' in status && status.revision !== target.revision) throw new Limitation('gate revision mismatch');
    const gate = qualityGate(status.status);
    const issues = await query(`issues/search?componentKeys=${project}&branch=${target.branch}&resolved=false&ps=100`);
    const findings = scopedFindings(issues, target, token);
    const current = latest(await query(search), target.branch);
    if (current.key !== a.key || current.revision !== a.revision || current.date !== a.date)
      return { ...result, status: 'stale' };
    return { ...result, status: gate, findings, checked: new Date().toISOString() };
  } catch (error) {
    const limitation = signal.aborted ? 'Cloud timeout' : failureDetail(error);
    return { ...result, status: limitation.includes('mismatch') ? 'mismatched' : 'unavailable', limitation };
  }
}

/** Snapshot of the framework's published main analysis only, not a candidate check. */
export async function frameworkGate(timeoutMs = 10_000): Promise<FrameworkGate> {
  const result: FrameworkGate = { project, branch, revision: null, analysisId: null, gate: 'unknown', limitation: null };
  let stage = 'main analysis';
  let signal: AbortSignal | undefined;
  try {
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647) {
      throw new Limitation('invalid timeout in milliseconds');
    }
    signal = AbortSignal.timeout(timeoutMs);
    const token = process.env.SONAR_TOKEN?.trim() ?? '';
    if (token && !/^[A-Za-z0-9._~+/-]+=*$/.test(token)) throw new Limitation('invalid SONAR_TOKEN format');
    const search = `${api}/project_analyses/search?project=${project}&branch=${branch}&p=1&ps=1`;
    const analysis = latest(await get(search, signal, token));
    if (!safeId(analysis.revision, /^[a-f\d]{40}$/i, token)) throw new Limitation('missing or invalid Git revision');
    result.revision = analysis.revision;
    if (!safeId(analysis.key, /^[\w-]{1,128}$/, token)) throw new Limitation('missing or invalid analysis key');
    result.analysisId = analysis.key;

    // A second query by project or branch could silently switch to a newer analysis.
    stage = 'main analysis quality gate';
    const url = `${api}/qualitygates/project_status?analysisId=${analysis.key}`;
    const gate = await get(url, signal, token, analysis.key);
    result.gate = qualityGate(checkScope(object(gate.projectStatus), analysis.key).status);
  } catch (error) {
    const detail = signal?.aborted ? `timed out after ${timeoutMs} ms` : failureDetail(error);
    result.limitation = `SonarQube Cloud ${stage}: ${detail}.`;
  }
  return result;
}
