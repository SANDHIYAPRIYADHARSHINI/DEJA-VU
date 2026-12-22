import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const root = realpathSync.native(join(import.meta.dirname, '..'));
export const sample = join(root, 'sample-app');
export const model = 'ollama:gemma4:e4b-it-q4_K_M';
export const verified = 'sha256:b3ed61468cbeb0424c981336ce7572bf137bd84a614bbf9b92d9da00da8737c8';
export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const files = ['app.ts', 'store.ts', 'cli.ts'] as const;

export function directory(path: string, create = false) {
  if (create && !lstatSync(path, { throwIfNoEntry: false })) mkdirSync(path, { mode: 0o700 });
  if (!lstatSync(path).isDirectory() || realpathSync.native(path) !== path) throw new Error('Unsafe directory');
  return path;
}

export function storage() {
  return directory(join(directory(join(root, 'runs'), true), 'autonomous'), true);
}

export function runPath(id: string, create = false) {
  if (!uuid.test(id)) throw new Error('Invalid run ID');
  const path = join(storage(), id);
  if (create) mkdirSync(path, { mode: 0o700 });
  return directory(path);
}

export function regular(path: string, optional = false) {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat && optional) return false;
  if (!stat?.isFile() || stat.nlink !== 1 || realpathSync.native(path) !== path) throw new Error('Unsafe file');
  return true;
}

export function read(path: string) {
  regular(path);
  return readFileSync(path, 'utf8');
}

export function save(path: string, data: unknown) {
  regular(path, true);
  const temp = `${path}.${randomUUID()}.tmp`;
  writeFileSync(temp, JSON.stringify(data, null, 2), { flag: 'wx', mode: 0o600, flush: true });
  renameSync(temp, path);
}

export function digest(value: string) {
  return `sha256:${createHash('sha256').update(value).digest('hex')}`;
}

export function exact(path: string, names: readonly string[]) {
  const entries = readdirSync(directory(path));
  if (entries.length !== names.length || entries.some(name => !names.includes(name))) throw new Error('Unexpected files');
}

export function revision(path: string) {
  exact(path, path === sample ? [...files, '.gitkeep'] : files);
  return digest(files.map(file => file + read(join(path, file))).join(''));
}

export function baseline() {
  if (revision(sample) !== verified) throw new Error('Unverified sample revision');
  if (process.env.DEJAVU_MODEL?.trim() !== model) throw new Error('Expected local Gemma configuration');
  return verified;
}
