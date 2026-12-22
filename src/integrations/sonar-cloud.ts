const project = 'SANDHIYAPRIYADHARSHINI_DEJA-VU';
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
function checkScope(data: Record<string, unknown>, analysisId?: string) {
  if ('project' in data && data.project !== project && object(data.project).key !== project) {
    throw new Limitation('project mismatch');
  }
  if (('projectKey' in data && data.projectKey !== project) || ('branch' in data && data.branch !== branch)) {
    throw new Limitation('project or branch mismatch');
  }
  if (analysisId && 'analysisId' in data && data.analysisId !== analysisId) {
    throw new Limitation('analysis ID mismatch');
  }
  return data;
}

async function get(url: string, signal: AbortSignal, token: string, analysisId?: string) {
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
    return checkScope(body, analysisId);
  } finally {
    if (!response.bodyUsed) await response.body?.cancel();
  }
}

function latest(body: Record<string, unknown>) {
  if (!Array.isArray(body.analyses)) throw new Limitation('missing analyses array');
  if (body.analyses.length === 0) throw new Limitation('no analysis found');
  if (body.analyses.length !== 1) throw new Limitation('expected exactly one analysis');
  if ('paging' in body) {
    const paging = object(body.paging);
    if (paging.pageIndex !== 1 || paging.pageSize !== 1) throw new Limitation('unexpected analysis page');
  }
  return checkScope(object(body.analyses[0]));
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
