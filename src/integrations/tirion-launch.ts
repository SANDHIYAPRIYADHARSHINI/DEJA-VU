import { accessSync, constants, lstatSync, realpathSync } from 'node:fs';
import { userInfo } from 'node:os';
import { isAbsolute, join } from 'node:path';

// Trust the OS account's standard installation, not npm's PATH, cwd or profile overrides.
export function tirionLaunch(dir: string) {
  const profile = userInfo().homedir;
  const windows = process.platform === 'win32';
  if (!isAbsolute(profile) || (windows && !/^[A-Za-z]:[\\/]/.test(profile))) {
    throw new Error('A local absolute OS profile is required.');
  }
  const executable = windows
    ? join(profile, 'AppData', 'Local', 'Programs', 'tirion', 'tirion.exe')
    : join(profile, '.local', 'bin', 'tirion');
  const file = lstatSync(executable);
  // Resolve the whole path so a redirected parent (including a junction) cannot escape.
  if (!file.isFile() || file.size === 0 || realpathSync.native(executable) !== executable) {
    throw new Error('Untrusted Tirion installation.');
  }
  accessSync(executable, constants.X_OK);

  const env: NodeJS.ProcessEnv = {
    TIRION_HOME: join(dir, 'home'), TEMP: dir, TMP: dir, TMPDIR: dir,
    TIRION_DISABLE_TELEMETRY: '1', TIRION_DISABLE_TRACE_UPLOADS: '1',
  };
  if (windows) env.USERPROFILE = profile;
  for (const key of ['SystemRoot', 'WINDIR', 'TIRION_SANDBOX', 'TIRION_SANDBOX_NETWORK', 'TIRION_SANDBOX_FACTS']) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  return { executable, env };
}
