import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { tirionLaunch } from '../src/integrations/tirion-launch.ts';

vi.mock('node:os', async importOriginal => {
  const os = await importOriginal<typeof import('node:os')>();
  return { ...os, userInfo: vi.fn(os.userInfo) };
});

const account = userInfo();
const windows = process.platform === 'win32';
const install = windows ? ['AppData', 'Local', 'Programs', 'tirion', 'tirion.exe'] : ['.local', 'bin', 'tirion'];
let dir = '';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.mocked(userInfo).mockReset();
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = '';
});

function fixture() {
  dir = realpathSync.native(mkdtempSync('runs/launcher-'));
  const profile = join(dir, 'Profile With Spaces');
  const executable = join(profile, ...install);
  vi.mocked(userInfo).mockReturnValue({ ...account, homedir: profile });
  const shadow = join(dir, 'untrusted');
  mkdirSync(shadow);
  writeFileSync(join(shadow, basename(executable)), 'not run', { mode: 0o700 });
  vi.stubEnv('PATH', shadow);
  vi.stubEnv('USERPROFILE', shadow);
  vi.stubEnv('LOCALAPPDATA', shadow);
  vi.stubEnv('HOME', shadow);
  return { executable, shadow };
}

test('selects only the absolute OS-account install and does not forward search or credential variables', () => {
  const { executable } = fixture();
  mkdirSync(dirname(executable), { recursive: true });
  writeFileSync(executable, 'fixture only', { mode: 0o700 });
  vi.stubEnv('SONAR_TOKEN', 'fixture');
  vi.stubEnv('TIRION_SANDBOX', 'preserved');
  const launch = tirionLaunch(dir);
  expect(launch.executable).toBe(executable);
  expect(launch.env.TIRION_HOME).toBe(join(dir, 'home'));
  expect(launch.env.TIRION_SANDBOX).toBe('preserved');
  expect(Object.keys(launch.env).map(key => key.toUpperCase())).not.toContain('PATH');
  for (const key of ['PATHEXT', 'ComSpec', 'SONAR_TOKEN', 'LOCALAPPDATA']) {
    expect(launch.env).not.toHaveProperty(key);
  }
});

test('refuses missing, directory and empty targets even when a PATH candidate exists', () => {
  const { executable } = fixture();
  expect(() => tirionLaunch(dir)).toThrow();
  mkdirSync(executable, { recursive: true });
  expect(() => tirionLaunch(dir)).toThrow('Untrusted');
  rmSync(executable, { recursive: true });
  writeFileSync(executable, '', { mode: 0o700 });
  expect(() => tirionLaunch(dir)).toThrow('Untrusted');
});

test('rejects a canonical path outside the expected installation directory', () => {
  const { executable, shadow } = fixture();
  mkdirSync(dirname(executable), { recursive: true });
  writeFileSync(executable, 'fixture only', { mode: 0o700 });
  // Model the realpath result of a parent junction without requiring link privileges.
  vi.spyOn(realpathSync, 'native').mockReturnValueOnce(join(shadow, basename(executable)));
  expect(() => tirionLaunch(dir)).toThrow('Untrusted');
});

test('never resolves a relative profile against the checkout', () => {
  vi.mocked(userInfo).mockReturnValue({ ...account, homedir: 'relative' });
  expect(() => tirionLaunch('runs')).toThrow('absolute OS profile');
});
