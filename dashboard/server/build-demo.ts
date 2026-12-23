import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'vite';
import { digest, directory, read, regular, root, save } from '../../phase3/files.ts';
import { validateRecording } from './public.ts';

const base = directory(join(root, 'dashboard'));
const dist = join(base, 'demo-dist');
function selected() {
  try {
    const path = join(directory(join(base, 'recording')), 'selection.json');
    regular(path);
    if (statSync(path).size > 128 * 1024 * 1024) throw new Error('Too large');
    const { recording, checksum } = JSON.parse(read(path));
    const data = validateRecording(recording);
    if (digest(JSON.stringify(data)) !== checksum) throw new Error('Changed recording');
    return data;
  } catch {
    throw new Error('Missing or invalid recording. Run demo:export with a closed campaign UUID.');
  }
}
const data = selected();
directory(dist, true);
await build({
  root: base,
  mode: 'demo',
  publicDir: false,
  build: { outDir: dist, emptyOutDir: true, sourcemap: false },
});
const assets = directory(join(dist, 'assets'));
for (const name of readdirSync(assets)) {
  if (!/^[\w-]+\.(?:woff2|js|css)$/.test(name)) throw new Error('Unexpected public asset');
  const path = join(assets, name);
  regular(path);
  if (name.endsWith('.woff2')) continue;
  if (
    /\/api\/campaigns|\/runs\/|runs\/campaigns|\.sqlite|proposalJson|rawResponse|checkpointState|SONAR_TOKEN|DEJAVU_MODEL|127\.0\.0\.1|localhost|[A-Za-z]:[\\/]Users[\\/]/i.test(
      // Permit only the exact manual Discord bridge origin as a standalone JS string.
      read(path).replaceAll(/(["'`])http:\/\/127\.0\.0\.1:4198\1/g, '""'),
    )
  ) {
    throw new Error(`Unexpected private or local-only reference in ${name}`);
  }
}
if (readdirSync(dist).sort().join() !== 'assets,index.html') throw new Error('Unexpected build output');
const output = join(dist, 'evidence.json');
save(output, data);
console.log({
  campaign: data.id,
  events: data.sequence,
  artifact: digest(read(output)),
  output: 'dashboard/demo-dist',
});
