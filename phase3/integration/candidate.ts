import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { directory, files, read, regular, root, sample, uuid } from '../files.ts';
import { audit, type Attempt } from '../mender.ts';
import type { Candidate } from '../../src/integrations/sonar-cloud.ts';

const git = process.platform === 'win32' ? 'C:\\Program Files\\Git\\cmd\\git.exe' : '/usr/bin/git';
const sha = /^[a-f0-9]{40}$/;
function command(cwd: string, args: string[], input = '', date?: string) {
  const identity = { name: 'DEJA VU verification', mail: 'verification@example.invalid' };
  return execFileSync(git, args, { cwd, input, encoding: 'utf8', timeout: 60000, windowsHide: true,
    stdio: 'pipe', env: { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR,
      GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
      GIT_TERMINAL_PROMPT: '0', GIT_ALLOW_PROTOCOL: 'file', GIT_NO_REPLACE_OBJECTS: '1',
      GIT_AUTHOR_NAME: identity.name, GIT_COMMITTER_NAME: identity.name,
      GIT_AUTHOR_EMAIL: identity.mail, GIT_COMMITTER_EMAIL: identity.mail,
      GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } });
}

export function baseRevision() {
  const base = command(root, ['rev-parse', 'HEAD']).trim();
  if (!sha.test(base)) throw new Error('Git base unavailable');
  for (const file of files) {
    if (command(root, ['cat-file', 'blob', `${base}:sample-app/${file}`]) !== read(join(sample, file)))
      throw new Error('Working baseline differs from Git');
  }
  return base;
}

// A private bare repository, not a worktree or index. No user changes or run files can be staged.
export function commitCandidate(id: string, dir: string, base: string, parent: string, source: string,
  attempt: Attempt, created: string): Candidate {
  if (!uuid.test(id) || !sha.test(parent) || baseRevision() !== base) throw new Error('Changed Git base');
  audit(source, attempt);
  const repo = directory(join(dir, 'candidate.git'), true);
  const run = (args: string[], input?: string) => command(repo, args, input, created);
  if (!regular(join(repo, 'HEAD'), true)) run(['init', '--bare', '--template=', '.']);
  // Borrow existing objects read-only, without invoking any upload-pack transport or copying refs.
  const objects = command(root, ['rev-parse', '--path-format=absolute', '--git-path', 'objects']).trim();
  if (/[\r\n]/.test(objects)) throw new Error('Invalid object directory');
  const info = directory(join(directory(join(repo, 'objects')), 'info'), true);
  const pointer = join(info, 'alternates');
  if (!regular(pointer, true)) writeFileSync(pointer, objects + '\n', { flag: 'wx', mode: 0o600, flush: true });
  if (read(pointer) !== objects + '\n') throw new Error('Changed object directory');
  function tree(path: string, name: string, replacement: string) {
    const entries = run(['ls-tree', '-z', path]).split('\0');
    const index = entries.findIndex(entry => entry.endsWith(`\t${name}`));
    if (index < 0) throw new Error('Missing candidate path');
    entries[index] = `${replacement}\t${name}`;
    return run(['mktree', '-z'], entries.join('\0')).trim();
  }
  const store = read(join(source, 'work', 'sample-app', 'store.ts'));
  const blob = run(['hash-object', '-w', '--stdin'], store).trim();
  const app = tree(`${base}:sample-app`, 'store.ts', `100644 blob ${blob}`);
  const top = tree(base, 'sample-app', `040000 tree ${app}`);
  const revision = run(['commit-tree', top, '-p', parent, '-m', `Verify isolated booking repair ${id}`]).trim();
  if (!sha.test(revision) || run(['diff', '--name-only', base, revision]).trim() !== 'sample-app/store.ts' ||
      run(['cat-file', 'blob', `${revision}:sample-app/store.ts`]) !== store) throw new Error('Unexpected Git scope');
  run(['update-ref', `refs/verification/${revision}`, revision]);
  return { revision, created, branch: `branch-dv-${id.replaceAll('-', '')}` };
}
