export type AgentName = 'scout' | 'echo' | 'mender' | 'skeptic';
export type Failure = 'duplicate' | 'interruption' | 'restart' | 'inconsistent-state';

export interface ReliabilityContract {
  readonly id: string;
  readonly operation: string;
  readonly failure: Failure;
  readonly requirements: readonly string[];
}

export interface Handover {
  readonly runId: string;
  readonly from: AgentName;
  readonly to: AgentName;
  readonly contract: ReliabilityContract;
  readonly summary: string;
}

export interface Incident {
  readonly id: string;
  readonly contractId: string;
  readonly observedAt: string;
  readonly violatedRequirements: readonly string[];
  readonly evidenceRefs: readonly string[];
}

export interface RepairAttempt {
  readonly id: string;
  readonly incidentId: string;
  readonly patchRef: string;
  readonly createdAt: string;
}

export interface VerificationResult {
  readonly attemptId: string;
  readonly requirementsPassed: boolean;
  readonly regressionsPassed: boolean;
  readonly sonarGate: 'passed' | 'failed' | 'unknown';
  readonly evidenceRefs: readonly string[];
}

export interface WorkflowCheckpoint {
  readonly runId: string;
  readonly step: AgentName;
  readonly completedAt: string;
  readonly summary: string;
}
