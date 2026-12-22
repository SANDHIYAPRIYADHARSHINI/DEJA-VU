import { fork } from 'node:child_process';
import { once } from 'node:events';
import type { Plan, Purchase, Scenario } from './contract.ts';
import { databasePath, requireScenario, runDirectory } from './storage.ts';
import type { Reply } from './check.ts';
import { inspect, type State } from './state.ts';

function launch(runId: string, id: Scenario, pause = false) {
  const setup = { scenarioId: requireScenario(id), pause };
  const child = fork(new URL('./worker.ts', import.meta.url), [], {
    cwd: runDirectory(runId),
    execArgv: [], timeout: 60_000, killSignal: 'SIGKILL', stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    env: { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR },
  });
  const exited = once(child, 'exit');
  async function message() {
    const received = once(child, 'message', { signal: AbortSignal.timeout(15_000) });
    const [value] = await Promise.race([received, exited]);
    if (!value || typeof value !== 'object') throw new Error('Worker exited before checkpoint');
    return value;
  }
  async function ready() {
    const readyMessage = message();
    child.send(setup);
    const { port } = await readyMessage;
    if (!Number.isInteger(port) || port <= 0 || port > 65535) throw new Error('Invalid worker port');
    return `http://127.0.0.1:${port}`;
  }
  async function crash() {
    if (!child.kill('SIGKILL')) throw new Error('Could not terminate worker');
    const [code, signal] = await exited;
    return { code, signal };
  }
  async function stop() {
    if (child.connected) child.disconnect();
    await exited;
  }
  return { child, ready, message, crash, stop };
}

async function post(base: string, request: Purchase, suffix = ''): Promise<Reply> {
  const response = await fetch(`${base}/bookings${suffix}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(request),
    signal: AbortSignal.timeout(20_000),
  });
  const data = await response.json();
  const body = data && typeof data === 'object' ? data as Record<string, unknown> : {};
  return { requestId: request.requestId, status: response.status, body };
}

export interface Trace {
  pids: number[];
  replies: Reply[];
  failureCheckpoint: string | null;
  checkpointAt?: string;
  checkpointState?: State;
  crashExit?: { code: number | null; signal: string | null };
}

type Start = (pause?: boolean) => ReturnType<typeof launch>;

async function interrupted(runId: string, plan: Plan, trace: Trace, start: Start) {
  const { first } = plan;
  const server = start(true);
  const base = await server.ready();
  const committed = server.message();
  const pending = post(base, first).then(reply => ({ reply }), (error: unknown) => ({ error }));
  const checkpoint = await Promise.race([committed, pending]);
  if (checkpoint.committed !== first.requestId) throw new Error('Did not reach commit before response');
  trace.checkpointAt = new Date().toISOString();
  if (plan.scenarioId === 'SC-003') {
    trace.failureCheckpoint = 'after_commit_before_response';
    trace.crashExit = await server.crash();
    const result = await pending;
    if (!('error' in result) || !(result.error instanceof TypeError)) throw new Error('Expected a dropped connection');
    trace.checkpointState = inspect(databasePath(runId, plan.scenarioId));
    trace.replies.push(await post(await start().ready(), first));
  } else {
    trace.failureCheckpoint = 'response_held_until_retry';
    trace.checkpointState = inspect(databasePath(runId, plan.scenarioId));
    const retry = await post(base, first);
    server.child.send('release');
    const delayed = await pending;
    if ('error' in delayed) throw delayed.error;
    trace.replies.push(delayed.reply, retry);
  }
}

export async function exercise(runId: string, plan: Plan, trace: Trace) {
  const { first, scenarioId } = plan;
  const workers: ReturnType<typeof launch>[] = [];
  function start(pause?: boolean) {
    const worker = launch(runId, scenarioId, pause);
    workers.push(worker);
    if (worker.child.pid) trace.pids.push(worker.child.pid);
    return worker;
  }
  try {
    if (scenarioId === 'SC-003' || scenarioId === 'SC-007') {
      await interrupted(runId, plan, trace, start);
      return;
    }
    const base = await start().ready();
    if (scenarioId === 'SC-004') {
      const peer = await start().ready();
      trace.replies.push(...await Promise.all([post(base, first), post(peer, plan.second)]));
      return;
    }
    const initial = await post(base, first);
    trace.replies.push(initial);
    if (scenarioId === 'SC-002') trace.replies.push(await post(base, first));
    if (scenarioId === 'SC-008') {
      trace.checkpointAt = new Date().toISOString();
      trace.checkpointState = inspect(databasePath(runId, scenarioId));
    }
    if (scenarioId === 'SC-005' || scenarioId === 'SC-008') trace.replies.push(await post(base, plan.second));
    if (scenarioId === 'SC-006' && Number.isSafeInteger(initial.body.id)) {
      const suffix = `/${initial.body.id}/cancel`;
      trace.replies.push(await post(base, first, suffix));
      trace.replies.push(await post(base, first, suffix));
    }
  } finally {
    await Promise.all(workers.map(worker => worker.stop()));
  }
}
