import { randomInt, randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync, readdirSync, statfsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { digest, directory, model, read, regular, root, save, uuid, verified } from '../files.ts';
import { contract } from '../../verification/contract.ts';

export function home() {
  return directory(join(directory(join(root, 'runs'), true), 'campaigns'), true);
}

export function campaignPath(base: string, id: string) {
  if (!uuid.test(id)) throw new Error('Invalid campaign ID');
  return directory(join(directory(base), id));
}

export function lock(base: string) {
  const file = join(directory(base), 'driver.sqlite');
  for (const suffix of ['', '-wal', '-shm', '-journal']) regular(file + suffix, true);
  const db = new DatabaseSync(file, { timeout: 0 });
  try {
    db.exec('BEGIN IMMEDIATE; CREATE TABLE IF NOT EXISTS probe(ok INTEGER); INSERT INTO probe VALUES (1)');
    return db; // Closing rolls back this transaction, including on actual process termination.
  } catch (error) {
    db.close();
    throw error;
  }
}

export function freeBytes(base: string) {
  const disk = statfsSync(base);
  return disk.bavail * disk.bsize;
}
export const reserveBytes = 2 * 1024 ** 3;
export const maxLogBytes = 96 * 1024 ** 2;

export function duration(command: string, args: string[]) {
  const smoke = command === 'smoke';
  if (!smoke && command !== 'start') throw new Error('Unknown campaign command');
  if (!args.length) return smoke ? 600_000 : 7 * 3600_000;
  const amount = Number(args[1]);
  if (args.length !== 2 || args[0] !== (smoke ? '--minutes' : '--hours') || !Number.isFinite(amount) ||
      amount <= 0 || amount > (smoke ? 60 : 24)) throw new Error('Invalid campaign duration');
  return Math.max(1000, Math.round(amount * (smoke ? 60_000 : 3600_000)));
}

export type Mode = 'processing' | 'waiting' | 'offline';
export type State = {
  campaignId: string; runId: string; iteration: number; targetMs: number; seed: number;
  model: string; revision: string; contractId: string; startedAt: string; updatedAt: string;
  lastEvent?: string; lastStep?: string;
  status: 'running' | 'stopped' | 'completed' | 'review'; sequence: number; hash: string;
  activeMs: number; waitingMs: number; downtimeMs: number; recoveries: number; gaps: number;
};

export function stateOf(base: string, id: string): State {
  const state: State = JSON.parse(read(join(campaignPath(base, id), 'state.json')));
  if (state.campaignId !== id || !uuid.test(state.runId) || state.revision !== verified || state.model !== model ||
      state.contractId !== contract.id || !Number.isSafeInteger(state.targetMs) || state.targetMs <= 0 ||
      state.targetMs > 24 * 3600_000) throw new Error('Changed campaign identity');
  return state;
}

export function unfinished(base: string) {
  return readdirSync(directory(base)).filter(name => uuid.test(name) && stateOf(base, name).status === 'running');
}

export function create(base: string, targetMs: number) {
  const campaignId = randomUUID();
  mkdirSync(join(directory(base), campaignId), { mode: 0o700 });
  const dir = campaignPath(base, campaignId);
  const now = new Date().toISOString();
  const state: State = { campaignId, runId: randomUUID(), iteration: 0, targetMs, seed: randomInt(0x80000000),
    model, revision: verified, contractId: contract.id, startedAt: now, updatedAt: now, status: 'running',
    activeMs: 0, waitingMs: 0, downtimeMs: 0, recoveries: 0, gaps: 0, sequence: 0, hash: '' };
  save(join(dir, 'state.json'), state);
  return state;
}

type Continuity = 'observed' | 'interrupted' | 'unknown';

export function elapsed(wall: number, monotonic: number, mode: Mode, continuity: Continuity = 'unknown') {
  const gap = wall < 0 || continuity === 'interrupted' || (wall > 90_000 && continuity !== 'observed') ||
    wall > 480_000 || Math.abs(wall - monotonic) > 2000;
  const ms = Math.max(0, wall);
  return { activeMs: !gap && mode === 'processing' ? ms : 0, waitingMs: !gap && mode === 'waiting' ? ms : 0,
    downtimeMs: gap || mode === 'offline' ? ms : 0, gap: gap && mode !== 'offline' };
}

export type Event = { campaignId: string; runId: string; sequence: number; timestamp: string; pid: number;
  event: string; elapsedMs: number; durationMs: number; mode: Mode; continuity: Continuity; quiet: boolean; gap: boolean; previous: string; hash: string;
  data: Record<string, unknown>; checkpoint: State };

export function events(dir: string, state: State): Event[] {
  const path = join(directory(dir), 'events.jsonl');
  const text = regular(path, true) ? read(path) : '';
  if (text && !text.endsWith('\n')) throw new Error('Incomplete evidence line; review required');
  let previous = '';
  const rows = text.trimEnd() ? text.trimEnd().split('\n').map((line, index) => {
    const row: Event = JSON.parse(line);
    const { hash, ...entry } = row;
    if (row.campaignId !== state.campaignId || !uuid.test(row.runId) || row.sequence !== index + 1 ||
        row.previous !== previous || digest(JSON.stringify(entry)) !== hash) throw new Error('Evidence chain mismatch');
    previous = hash;
    return row;
  }) : [];
  const anchor = rows[state.sequence - 1];
  if (state.sequence && (!anchor || anchor.hash !== state.hash ||
      JSON.stringify({ ...anchor.checkpoint, hash: anchor.hash }) !== JSON.stringify(state))) throw new Error('Missing or changed campaign evidence');
  return rows;
}

export function ledger(base: string, state: State, monitor?: (since: number, now: number) => Continuity) {
  const dir = campaignPath(base, state.campaignId);
  const file = join(dir, 'events.jsonl');
  const rows = events(dir, state);
  const last = rows.at(-1);
  if (last) {
    const saved = { ...last.checkpoint, hash: last.hash };
    // A crash can occur between the flushed append and the atomic projection rename.
    Object.assign(state, saved);
    save(join(dir, 'state.json'), state);
  }
  let mode: Mode = 'offline';
  let tick = performance.now();
  const seen = new Set(rows.filter(r => r.runId === state.runId).map(r => r.data.key));
  function emit(event: string, data: Record<string, unknown> = {}, next: Mode = 'processing',
    change: Partial<Pick<State, 'status' | 'iteration' | 'runId'>> = {}) {
    const now = Date.now();
    const current = performance.now();
    const durationMs = now - Date.parse(state.updatedAt);
    const continuity = monitor?.(Date.parse(state.updatedAt), now) ?? 'unknown';
    const delta = elapsed(durationMs, current - tick, mode, continuity);
    const timestamp = new Date(now).toISOString();
    const checkpoint: State = { ...state, ...change, updatedAt: timestamp, sequence: state.sequence + 1,
      lastEvent: event, ...(typeof data.step === 'string' && { lastStep: data.step }),
      activeMs: state.activeMs + delta.activeMs, waitingMs: state.waitingMs + delta.waitingMs,
      downtimeMs: state.downtimeMs + delta.downtimeMs, gaps: state.gaps + Number(delta.gap),
      recoveries: state.recoveries + Number(event === 'checkpoint_recovery') };
    const entry = { campaignId: state.campaignId, runId: state.runId, sequence: checkpoint.sequence,
      timestamp, pid: process.pid, event, data, mode, continuity, gap: delta.gap, durationMs, quiet: durationMs > 90_000,
      elapsedMs: now - Date.parse(state.startedAt), previous: state.hash, checkpoint };
    const hash = digest(JSON.stringify(entry));
    regular(file, true);
    appendFileSync(file, `${JSON.stringify({ ...entry, hash })}\n`, { flush: true, mode: 0o600 });
    Object.assign(state, checkpoint, { hash });
    save(join(dir, 'state.json'), state);
    tick = current;
    mode = next;
    if (change.runId) seen.clear();
    else if (data.key) seen.add(data.key);
  }
  function once(key: string, event: string, data: Record<string, unknown>) {
    if (!seen.has(key)) emit(event, { ...data, key });
  }
  function budget() {
    return freeBytes(dir) >= reserveBytes && statSync(file).size < maxLogBytes;
  }
  const finalizing = last?.event === 'workflow_completed' && last.runId === state.runId;
  return { state, dir, emit, once, budget, finalizing };
}

export type Ledger = ReturnType<typeof ledger>;
