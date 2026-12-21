import { randomUUID } from 'node:crypto';
import { closeSync, lstatSync, mkdirSync, openSync, realpathSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { scenarios, type Scenario } from './contract.ts';

// Anchor storage to this installation, never the caller's working directory or environment.
const project = realpathSync.native(join(import.meta.dirname, '..'));
const runs = join(project, 'runs');
const booking = join(runs, 'booking');
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function requireScenario(value: unknown): Scenario {
  const known = scenarios.find(id => id === value);
  if (!known) throw new Error('Invalid scenario identifier');
  return known;
}

function checkedDirectory(path: string) {
  const canonical = realpathSync.native(path);
  if (canonical !== path || !lstatSync(path).isDirectory()) throw new Error('Unsafe booking directory');
  return canonical;
}

function storageRoot(create: boolean) {
  // Check each parent before creating anything beneath it, including on Windows junctions.
  for (const path of [runs, booking]) {
    if (create) mkdirSync(path, { recursive: true, mode: 0o700 });
    checkedDirectory(path);
  }
  return booking;
}

export function createRunDirectory() {
  const runId = randomUUID();
  const path = join(storageRoot(true), runId);
  mkdirSync(path, { mode: 0o700 });
  const directory = relative(project, checkedDirectory(path));
  return { runId, directory };
}

export function runDirectory(runId: string) {
  if (typeof runId !== 'string' || !uuid.test(runId)) throw new Error('Invalid booking run identifier');
  return checkedDirectory(join(storageRoot(false), runId));
}

function checkFile(path: string, required: boolean) {
  const file = lstatSync(path, { throwIfNoEntry: false });
  if (!file && !required) return;
  if (!file?.isFile() || file.nlink !== 1 || realpathSync.native(path) !== path) {
    throw new Error('Unsafe or missing booking file');
  }
}

export function evidencePath(runId: string) {
  const path = join(runDirectory(runId), 'events.jsonl');
  checkFile(path, false);
  return path;
}

function databaseLocation(runId: string, id: Scenario) {
  const name = `${requireScenario(id)}.sqlite`;
  return join(runDirectory(runId), name);
}

export function reserveDatabase(runId: string, id: Scenario) {
  const path = databaseLocation(runId, id);
  closeSync(openSync(path, 'wx', 0o600));
  return relative(project, path);
}

export function databasePath(runId: string, id: Scenario) {
  const path = databaseLocation(runId, id);
  checkFile(path, true);
  for (const suffix of ['-journal', '-wal', '-shm']) checkFile(path + suffix, false);
  return path;
}

// A worker may only reopen a file the parent reserved in its own UUID directory.
export function workerDatabase(id: Scenario) {
  const cwd = process.cwd();
  const runId = basename(cwd);
  if (runDirectory(runId) !== cwd) throw new Error('Unexpected booking worker directory');
  return databasePath(runId, id);
}
