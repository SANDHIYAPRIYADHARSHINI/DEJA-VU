import type { Campaign } from '../server/data.ts';

// The deployable artifact contains one validated receipt, never an API fallback.
export async function loadRecording(signal: AbortSignal, request = fetch): Promise<Campaign> {
  const response = await request('./evidence.json', {
    signal,
    credentials: 'omit',
    redirect: 'error',
    mode: 'same-origin',
  });
  if (!response.ok) throw new Error('Missing evidence');
  const c: Campaign = await response.json();
  if (
    c.status === 'running' ||
    !c.events?.length ||
    c.events.length !== c.sequence ||
    !c.stats ||
    Object.keys(c.diffs).length
  )
    throw new Error('Not a recording');
  return c;
}
