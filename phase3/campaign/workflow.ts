import { mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { AgentName } from '../../src/contracts/index.ts';
import { frameworkGate } from '../../src/integrations/sonar-cloud.ts';
import { newRun, runScenario } from '../../verification/run.ts';
import { analyst, groupIncidents, metrics } from '../agents.ts';
import { baseline, directory, model, read, regular, runPath, save, storage } from '../files.ts';
import { activity, drive, prior, type Step } from '../journal.ts';
import { confirmBaseline, type Evidence } from '../skeptic.ts';
import { historical, memory, remember, type Knowledge } from './memory.ts';
import { repair } from './repair.ts';
import { schedule } from './scout.ts';
import { ollama, timeout } from './resources.ts';
import type { Ledger } from './storage.ts';
import { observation } from './observation.ts';

export type Execute = <T>(step: string, agent: AgentName, handler: () => Promise<T>) => Promise<T>;

export async function inspect(log: Ledger) {
  log.emit('integration_check', { model }, 'waiting');
  const limitation = await ollama();
  if (limitation) log.emit('integration_failure', { integration: 'Ollama', limitation }, 'waiting');
  const framework = await frameworkGate(timeout('HTTP'));
  log.emit('quality_gate', { framework });
  if (framework.limitation) log.emit('integration_failure', { integration: 'SonarQube Cloud', limitation: framework.limitation });
}

async function echo(log: Ledger, execute: Execute, plan: ReturnType<typeof schedule>) {
  const evidence: Evidence[] = [];
  for (const config of plan.configurations) {
    const key = `echo-${config.scenarioId}`;
    log.once(`config-${key}`, 'scenario_selected', { ...config, agent: 'echo' });
    const result = await execute(key, 'echo', async () => {
      for (let trial = 1; trial <= 2; trial++) {
        const e = await runScenario(newRun(), config.scenarioId, config.seed, config.parameters);
        if (e.harnessPassed) return e;
        log.emit('integration_failure', { integration: 'fixture', trial, ...observation(e) });
      }
      throw new Error('Fixture failed twice');
    });
    log.once(key, 'database_observation', { agent: 'echo', ...observation(result) });
    evidence.push(result);
  }
  confirmBaseline(evidence, plan.configurations);
  return evidence;
}

function openRun(log: Ledger) {
  const { runId, campaignId, iteration } = log.state;
  const path = join(storage(), runId);
  try { mkdirSync(path, { mode: 0o700 }); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
  const dir = runPath(runId);
  const receipt = join(dir, 'campaign.json');
  const identity = { campaignId, iteration, runId };
  if (!regular(receipt, true)) save(receipt, identity);
  else if (JSON.stringify(JSON.parse(read(receipt))) !== JSON.stringify(identity)) throw new Error('Changed campaign workflow');
  return dir;
}

export async function investigate(log: Ledger, recovering: boolean) {
  baseline();
  const { runId, iteration, seed } = log.state;
  const dir = openRun(log);
  const knowledge = memory(dirname(log.dir));
  const reason = analyst(runId, timeout('MODEL'));
  const disposable: string[] = [];
  await drive(runId, recovering, async driver => {
    const steps: Step[] = [];
    const execute: Execute = async (step, agent, handler) => {
      if (!log.budget()) throw new Error('Resource limit');
      steps.push(activity(step, agent, async () => {
        log.emit('agent_started', { agent, step });
        return handler();
      }));
      const results = await driver.execute(steps);
      log.once(`saved-${step}`, 'checkpoint', { step, agent });
      return prior(results, step);
    };
    const plan = await execute('scout', 'scout', async () => {
      const risks = knowledge.risks();
      const unavailable = iteration ? null : await ollama();
      if (unavailable) log.emit('integration_failure', { agent: 'scout', integration: 'Ollama', limitation: unavailable });
      if (!iteration && !unavailable) log.emit('model_requested', { agent: 'scout', model });
      const recommendation = iteration || unavailable ? null : await reason('scout', 'scout',
        'Choose one scenario ID for first investigation. Prioritize measured risks and justify the choice.',
        { risks, scenarios: 'SC-001 purchase, SC-002 retry, SC-003 crash, SC-004 race, SC-005 second purchase, SC-006 cancellation, SC-007 delay, SC-008 conflict' });
      if (!iteration && !unavailable) log.emit(recommendation ? 'model_completed' : 'integration_failure', { integration: 'Gemma', agent: 'scout', reference: 'scout.model.json' });
      return schedule(seed, iteration, risks, recommendation);
    });
    log.once('plan', 'agent_decision', { agent: 'scout', ...plan, replayed: driver.replayed() });
    const evidence = await echo(log, execute, plan);
    const incidents = groupIncidents(evidence);
    log.once('group', 'agent_decision', { agent: 'echo', fingerprints: incidents.map(item => item.id) });
    for (const incident of incidents) {
      const id = incident.id;
      const known: Knowledge = await execute(`echo-${id}`, 'echo', async () => {
        const previous = knowledge.load(id);
        const current = previous ?? remember(incident);
        if (!previous) current.compatible = historical(id, source => log.emit('human_review', { source, reason: 'Unusable historical evidence' }));
        current.violatedInvariants = [...new Set([...current.violatedInvariants, ...incident.violatedInvariants])];
        return current;
      });
      knowledge.store(known);
      log.once(`incident-${id}`, 'incident', { fingerprint: id, violatedInvariants: incident.violatedInvariants,
        before: incident.evidence.map(observation), reproduce: incident.reproduce, severity: incident.severity });
      await repair({ log, execute, knowledge, known, incident, reason, evidence, disposable });
    }
    save(join(dir, 'campaign-results.json'), { plan, metrics: metrics(evidence), incidents: incidents.map(i => i.id) });
  }, undefined, 'host');
  // Retain databases, references, regression receipts and all original proposals.
  for (const check of disposable) {
    for (const tree of ['tests', 'src', 'phase3', 'contracts', 'verification']) {
      rmSync(directory(join(directory(check), tree)), { recursive: true, maxRetries: 3 });
    }
  }
}
