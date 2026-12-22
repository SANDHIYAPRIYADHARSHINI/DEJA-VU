import { accessSync, constants } from 'node:fs';
import { join } from 'node:path';
import { frameworkGate } from '../../src/integrations/sonar-cloud.ts';
import { tirionLaunch } from '../../src/integrations/tirion-launch.ts';
import { baseline, directory, model, root, storage } from '../files.ts';
import { executionMode } from '../mender.ts';
import { freeBytes, home, lock, reserveBytes, unfinished } from './storage.ts';

export function timeout(name: 'MODEL' | 'HTTP') {
  const max = name === 'MODEL' ? 180_000 : 10_000;
  const ms = Number(process.env[`CAMPAIGN_${name}_TIMEOUT_MS`] ?? max);
  if (!Number.isSafeInteger(ms) || ms < 500 || ms > max) throw new Error('Invalid campaign timeout');
  return ms;
}

export async function ollama() {
  const expected = model.slice('ollama:'.length);
  const signal = AbortSignal.timeout(timeout('HTTP'));
  try {
    const response = await fetch('http://127.0.0.1:11434/api/tags', { signal, redirect: 'error' });
    if (!response.ok) return `Ollama HTTP ${response.status}`;
    const data = await response.json() as { models?: { name: string }[] };
    return data.models?.some(item => item.name === expected) ? null : `Missing local model ${expected}`;
  } catch { return signal.aborted ? 'Local Ollama timed out' : 'Local Ollama unavailable or invalid model list'; }
}

function check(run: () => unknown) {
  try { run(); return true; } catch { return false; }
}

export async function preflight() {
  const base = home();
  const bytes = freeBytes(base);
  const campaigns = unfinished(base);
  const checks = {
    node24: process.versions.node.startsWith('24.'),
    omega: check(() => {
      for (const name of ['core', 'sdk', 'memory']) accessSync(new URL(import.meta.resolve(`@future-agi/omega-${name}`)));
    }),
    host: check(() => executionMode('host')), verifiedBaselineAndGemma: check(baseline),
    timeouts: check(() => timeout('MODEL')), tirion: check(() => tirionLaunch(base)),
    directories: check(() => {
      for (const name of ['sample-app', 'verification', 'contracts', 'tests', 'src', 'phase3']) directory(join(root, name));
      for (const dir of [base, storage(), directory(join(root, 'runs', 'booking'), true)]) accessSync(dir, constants.W_OK);
    }),
    databaseAndExclusiveLock: check(() => lock(base).close()), disk: bytes >= reserveBytes,
    noUnfinishedCampaign: !campaigns.length,
  };
  const unavailable = await ollama();
  const framework = await frameworkGate(timeout('HTTP'));
  return { ready: Object.values(checks).every(Boolean) && !unavailable, checks, model, ollama: unavailable ?? 'available',
    node: process.version, freeBytes: bytes, reserveBytes, campaigns, optionalSonar: framework };
}
