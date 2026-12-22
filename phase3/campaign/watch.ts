import { isMainThread, Worker, workerData } from 'node:worker_threads';

// Synchronous Tirion, tsc and Vitest children can legitimately occupy the
// driver for minutes. Sample scheduler continuity off the blocked main thread.
// This never emits work events or advances any campaign clock by itself.
if (!isMainThread && workerData instanceof SharedArrayBuffer) {
  const clock = new BigInt64Array(workerData);
  const sample = () => {
    const now = BigInt(Date.now());
    const last = Atomics.load(clock, 0);
    if (now < last || now - last > 10_000n) Atomics.store(clock, 1, now);
    Atomics.store(clock, 0, now);
  };
  setInterval(sample, 1000);
}

export function watch() {
  const buffer = new SharedArrayBuffer(16);
  const clock = new BigInt64Array(buffer);
  Atomics.store(clock, 0, BigInt(Date.now()));
  const worker = new Worker(new URL('./watch.ts', import.meta.url), { workerData: buffer, execArgv: [],
    env: { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR } });
  let failed = false;
  worker.on('error', () => { failed = true; });
  function continuity(since: number, now: number) {
    if (failed) return 'unknown';
    const last = Number(Atomics.load(clock, 0));
    if (Number(Atomics.load(clock, 1)) > since || now - last > 10_000) return 'interrupted';
    return last > since ? 'observed' : 'unknown';
  }
  return { continuity, close: () => worker.terminate() };
}
