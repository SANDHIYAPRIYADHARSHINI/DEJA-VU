import type { VerificationResult } from '../contracts/index.ts';

// Only a verified analysis of the proposed revision can supply a passing gate.
// Missing configuration, stale reports and unknown outcomes must not approve a repair.
export interface SonarAnalysis {
  readonly project?: { readonly key: string };
  readonly revision?: string;
  readonly status?: string;
  readonly qualityGate?: { readonly status: string };
}

// Map an already authenticated SonarQube Cloud analysis payload, never arbitrary HTTP input.
export function matchingGate(projectKey: string, revision: string, analysis?: SonarAnalysis): VerificationResult['sonarGate'] {
  if (!projectKey.trim() || !revision.trim() || analysis?.project?.key !== projectKey ||
      analysis.revision !== revision || analysis.status !== 'SUCCESS') return 'unknown';
  if (analysis.qualityGate?.status === 'OK') return 'passed';
  return analysis.qualityGate?.status === 'ERROR' ? 'failed' : 'unknown';
}

export function canResume(result: VerificationResult): boolean {
  return result.requirementsPassed && result.regressionsPassed && result.sonarGate === 'passed';
}
