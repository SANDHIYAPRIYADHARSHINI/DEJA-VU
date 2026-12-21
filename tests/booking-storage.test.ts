import { fork } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { scenarios, type Scenario } from '../verification/contract.ts';
import { newRun, runScenario } from '../verification/run.ts';
import { databasePath, evidencePath, requireScenario, reserveDatabase, runDirectory } from '../verification/storage.ts';

// Windows can deny hard-link creation. Model only the link count on real test files.
const linked = vi.hoisted(() => new Set<string>());
vi.mock('node:fs', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs')>();
  return { ...fs, lstatSync(path: string, options?: { throwIfNoEntry: false }) {
    const stat = options ? fs.lstatSync(path, options) : fs.lstatSync(path);
    if (stat && linked.has(path)) stat.nlink = 2;
    return stat;
  } };
});

let run: ReturnType<typeof newRun>;

beforeEach(() => {
  run = newRun();
});

afterEach(() => {
  linked.clear();
  vi.restoreAllMocks();
  rmSync(run.directory, { recursive: true, force: true });
});

test('only exact contract IDs can select a database, including through the runner', async () => {
  for (const id of scenarios) expect(requireScenario(id)).toBe(id);
  for (const value of ['SC-008', 'sc-001', 'SC-001 ', 'SC-001.sqlite', '../SC-001', '..\\SC-001',
    '/tmp/SC-001', 'C:\\temp\\SC-001', 'file:SC-001', ':memory:', 'SC-001\0', ['SC-001'], null]) {
    expect(() => requireScenario(value)).toThrow('Invalid scenario');
  }
  await expect(runScenario(run, '../SC-001' as Scenario, 42)).rejects.toThrow('Invalid scenario');
  expect(existsSync(evidencePath(run.runId))).toBe(false);
});

test('only canonical UUID run directories under the project are accepted', () => {
  expect(runDirectory(run.runId)).toBe(realpathSync.native(run.directory));
  for (const value of ['', '.', '..', `../${run.runId}`, `..\\${run.runId}`, resolve(run.directory),
    '00000000-0000-0000-0000-000000000000', `${run.runId}:stream`]) {
    expect(() => runDirectory(value)).toThrow('Invalid booking run');
  }
  // A redirected parent (including a Windows junction) must not be followed.
  vi.spyOn(realpathSync, 'native').mockReturnValueOnce(resolve('other'));
  expect(() => runDirectory(run.runId)).toThrow('Unsafe booking directory');
});

test('workers may only reopen a reserved regular file, never a missing file or directory', () => {
  expect(() => databasePath(run.runId, 'SC-001')).toThrow('Unsafe or missing');
  mkdirSync(join(run.directory, 'SC-001.sqlite'));
  expect(() => databasePath(run.runId, 'SC-001')).toThrow('Unsafe or missing');
  const path = reserveDatabase(run.runId, 'SC-002');
  expect(databasePath(run.runId, 'SC-002')).toBe(realpathSync.native(path));
  expect(() => reserveDatabase(run.runId, 'SC-002')).toThrow();
});

test('linked database, SQLite sidecar and evidence targets are rejected before use', () => {
  const path = resolve(reserveDatabase(run.runId, 'SC-001'));
  for (const suffix of ['-journal', '-wal', '-shm']) {
    writeFileSync(path + suffix, 'fixture');
    linked.add(path + suffix);
    expect(() => databasePath(run.runId, 'SC-001')).toThrow('Unsafe or missing');
    rmSync(path + suffix);
  }
  linked.add(path);
  const evidence = evidencePath(run.runId);
  writeFileSync(evidence, 'fixture');
  linked.add(evidence);
  expect(() => databasePath(run.runId, 'SC-001')).toThrow('Unsafe or missing');
  expect(() => evidencePath(run.runId)).toThrow('Unsafe or missing');
});

async function rejectedWorker(cwd: string, args: string[], setup?: object) {
  const child = fork(resolve('verification/worker.ts'), args, {
    cwd, execArgv: [], timeout: 10_000, stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  });
  const exited = once(child, 'close');
  let diagnostic = '';
  child.stderr?.on('data', chunk => { diagnostic += chunk; });
  if (setup) child.send(setup);
  const [code, signal] = await exited;
  expect(signal).toBeNull();
  expect(code).toBe(1);
  return diagnostic;
}

test('the real worker rejects legacy path arguments, IPC paths and traversal identifiers',
  { timeout: 40_000 }, async () => {
    const path = reserveDatabase(run.runId, 'SC-001');
    const unexpected = resolve(run.directory, 'unexpected.sqlite');
    expect(await rejectedWorker(run.directory, [unexpected, '10', ''])).toContain('no arguments');
    expect(await rejectedWorker(run.directory, [], { scenarioId: 'SC-001', pause: false, path: unexpected }))
      .toContain('Invalid worker configuration');
    expect(await rejectedWorker(run.directory, [], { scenarioId: '../SC-001', pause: false }))
      .toContain('Invalid scenario');
    expect(existsSync(unexpected)).toBe(false);
    expect(statSync(path).size).toBe(0);
  });

test('the real worker refuses a lookalike directory outside booking storage', async ({ onTestFinished }) => {
  const path = reserveDatabase(run.runId, 'SC-001');
  const root = mkdtempSync('runs/worker-');
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const fake = join(root, run.runId);
  mkdirSync(fake, { recursive: true });
  expect(await rejectedWorker(fake, [], { scenarioId: 'SC-001', pause: false })).toContain('Unexpected booking worker directory');
  expect(existsSync(join(fake, 'SC-001.sqlite'))).toBe(false);
  expect(statSync(path).size).toBe(0);
});
