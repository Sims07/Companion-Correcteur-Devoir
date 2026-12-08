import type { GradingCallFailure } from '../../shared/domain/gradingDiagnostics.ts';
import type { DiagnosticModelResult, GradingProposal } from '../../correction/api/index.ts';
import type { ExecutionProfile } from '../../ai-engine/api/profile.ts';
import type { ScheduledAiCall } from '../../ai-engine/api/execution.ts';
import type { ResponsesRoundMetrics } from '../../shared/domain/sharedResponsesContext.ts';
import type { AiModelConfiguration } from '../../shared/domain/aiModelProfiles.ts';
import type { aiTransport } from '../../shared/domain/lmStudioTransport.ts';
import type { assessCampaign, TrialMeasurement, ValidationCategory, ValidationTarget } from './experimentalValidation.ts';

export interface ExperimentalTrial extends TrialMeasurement {
  arm?: import('./referenceComparison.ts').ReferenceArm;
  proposal?: GradingProposal;
  diagnostics: DiagnosticModelResult[];
  peakWorkers: number;
  scheduledCalls: ScheduledAiCall[];
  responses: ResponsesRoundMetrics[];
  calls: number;
  errorMessage?: string;
  finalFailures?: GradingCallFailure[];
}
export type ExperimentalConfigurationSnapshot = Omit<AiModelConfiguration, 'apiKey' | 'endpoint'> & { transport: ReturnType<typeof aiTransport> };

/** Persisted campaign contract, independent of the use case that executes it. */
export interface ExperimentalCampaign {
  id: string;
  createdAt: string;
  category: ValidationCategory;
  corpusId: string;
  referenceGrades?: Record<string, number>;
  targets: ValidationTarget[];
  references: Record<string, number[]>;
  trials: ExperimentalTrial[];
  assessment: ReturnType<typeof assessCampaign> | undefined;
  issues: string[];
  profile: ExecutionProfile;
  requested: ExperimentalConfigurationSnapshot;
  applied: ExperimentalConfigurationSnapshot;
  observed: { sharedContextTrials: number; calls: number };
  runtime: string;
  quantization: string;
  savedDiagramProfile?: { id: string; name: string; updatedAt: string };
}
