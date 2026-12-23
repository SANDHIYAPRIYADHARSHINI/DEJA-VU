import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { digest, directory, read, regular, root, save, uuid } from '../../phase3/files.ts';
import { snapshot } from './data.ts';
import { publicRecording } from './public.ts';
import { rehearsal } from './phone.ts';
import { latestIntegration } from './integration.ts';
import { submission } from './submission.ts';

const [, , kind, id] = process.argv;
try {
  if (!id || !uuid.test(id) || process.argv.length !== 4 || !['demo', 'submission'].includes(kind ?? '')) {
    throw new Error('Invalid ID');
  }
  const runs = directory(join(root, 'runs'));
  const local = snapshot(runs, id);
  const c =
    kind === 'demo'
      ? publicRecording(local, rehearsal(runs, local), latestIntegration(runs))
      : publicRecording(local);
  if (kind === 'demo') {
    const recording = directory(join(directory(join(root, 'dashboard')), 'recording'), true);
    const checksum = digest(JSON.stringify(c));
    save(join(recording, 'selection.json'), { checksum, recording: c });
    console.log({
      campaign: c.id,
      events: c.sequence,
      checksum,
      output: 'dashboard/recording/selection.json',
    });
  } else {
    const dir = directory(join(runs, 'submission'), true);
    const name = `campaign-${c.id}.evidence.jsonl`;
    const file = join(dir, name);
    const text = submission(c);
    if (regular(file, true)) {
      if (read(file) !== text) throw new Error('Different submission exists');
    } else {
      // Exclusive creation works on hosts that do not support hard links.
      writeFileSync(file, text, { flag: 'wx', flush: true, mode: 0o600 });
      if (read(file) !== text) throw new Error('Incomplete receipt');
    }
    console.log({
      campaign: c.id,
      events: c.sequence,
      checksum: digest(text),
      output: `runs/submission/${name}`,
    });
  }
} catch {
  console.error(
    'Export refused. Supply one closed campaign UUID. Check the source ledger, output directory and any existing submission for conflicts.',
  );
  process.exitCode = 1;
}
