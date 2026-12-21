import type { useLaboratoryReports } from './useLaboratoryReports.ts';
import type { ModelEvaluationRecord } from '../../evaluation/domain/modelEvaluation.ts';
import type { Rubric } from '../../correction/domain/rubric.ts';
import type { ImageInput } from '../../correction/ports/aiProvider.ts';
import type { AiModelProfile } from '../../shared/domain/aiModelProfiles.ts';
import type { PilotCase } from '../../evaluation/domain/pilotEvaluationProtocol.ts';
import type { DiagramThinkSetting } from '../../evaluation/ports/evaluationVision.ts';
import type { DiagramDecisionCheckpoint } from '../../evaluation/domain/diagramLabHistory.ts';
import type { DiagramMethod } from '../../evaluation/domain/scientificDiagramProtocol.ts';
import type { QuestionContractVariant, QuestionContractCase } from '../../evaluation/domain/questionContractPilot.ts';
import type { PilotModelMemoryRelease } from '../../evaluation/ports/pilotModelMemory.ts';
import type { RefObject } from 'react';

export interface PilotRunOptions {
  pilotCase: PilotCase | QuestionContractCase;
  stage: 'vision' | 'analysis' | 'integrated';
  profiles: AiModelProfile[];
  caseImages: ImageInput[];
  contractVariant?: QuestionContractVariant;
  diagram?: { rubric: Rubric; question: string; method: DiagramMethod; caseId?: string; repetition?: number; imageCount?: number; thinkSetting?: DiagramThinkSetting; respectProfileThinking?: boolean; previousDecisionRun?: DiagramDecisionCheckpoint; inspectionCheckpoint?: DiagramDecisionCheckpoint['inspectionCheckpoint'] };
  retainModelAfterRun?: boolean;
}

export interface LaboratoryProtocol {
  busy: boolean;
  aiModelProfiles: AiModelProfile[];
  selectedEvaluationProfileIds: string[];
  releasePilotModels?: PilotModelMemoryRelease;
  startModelEvaluation: (options: PilotRunOptions) => Promise<ModelEvaluationRecord | undefined>;
  evaluationAbortController: RefObject<AbortController | null>;
  evaluationCancelledRef: RefObject<boolean>;
  pilotMemoryErrorRef: RefObject<string | null>;
  reports: ReturnType<typeof useLaboratoryReports>;
}
