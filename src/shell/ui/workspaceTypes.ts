import type { VoiceNotebookPort } from '../../correction/ports/voiceNotebook.ts';
import type { RadarPromotions } from '../../evaluation/ports/radarPromotions.ts';
import type { ExperimentalLabRepository } from '../../evaluation/ports/experimentalLabRepository.ts';
import type { CorrectionExecutionSnapshot } from '../../correction/domain/operationalConfiguration.ts';
import type { OperationalConfigurationStorage } from '../../correction/ports/operationalConfigurationStorage.ts';
import type { PublishedExecutionProfiles } from '../../evaluation/ports/publishedExecutionProfiles.ts';
import type { RadarBatteryExecution } from '../../evaluation/domain/radarBatteryExecution.ts';
import type { EvaluationActivityStatus } from '../../evaluation/domain/evaluationActivityStatus.ts';
import type { ScientificDiagramAnalysisService } from '../../correction/application/scientificDiagramAnalysisService.ts';
import type { CopyAnnotation } from '../../correction/domain/copyAnnotationFeature.ts';
import type { CorrectionWorkspaceService } from '../../correction/application/correctionWorkspaceService.ts';
import type { ModelEvaluationService } from '../../evaluation/application/modelEvaluationService.ts';
import type { StorageDiagnosticsService } from '../../shared/application/storageDiagnosticsService.ts';
import type { GradingProposal, ReviewedCriterion } from '../../correction/domain/grading.ts';
import type { ScientificDiagramAnalysis } from '../../correction/domain/scientificDiagram.ts';
import type { ScientificPageClassification } from '../../correction/domain/scientificPageClassification.ts';
import type { ImageInput } from '../../correction/ports/aiProvider.ts';
import type { StudentIdentity } from '../../correction/domain/studentIdentity.ts';
import type { TeacherAnnotationInkColor } from '../../correction/domain/teacherAnnotationColor.ts';
import type { LocalCorrectionService } from '../../correction/application/localCorrectionService.ts';
import type { BackgroundCorrectionService } from '../../correction/application/backgroundCorrectionService.ts';
import type { EvaluationVisionGateway } from '../../evaluation/ports/evaluationVision.ts';
import type { DiagramLabArchiveRepository } from '../../evaluation/ports/diagramLabArchiveRepository.ts';
import type { PilotModelMemoryRelease } from '../../evaluation/ports/pilotModelMemory.ts';
import type { WorkspacePreferencesStorage } from '../ports/workspacePreferences.ts';

export type EvaluationStageMode = 'vision' | 'analysis' | 'integrated';

export type EvaluationActivity = {
  title: string;
  journey: 'custom' | 'diagrams' | 'biology';
  targetId: string;
  profiles: string;
  campaignId?: string;
  scenario?: 'contracts' | 'repeatability' | 'copies';
  status: EvaluationActivityStatus;
  error?: string;
  radarBattery?: RadarBatteryExecution;
};

export type DiagnosticCriterionScore = { criterionId: string; title: string; points: number; maxPoints: number };

export type AssignmentDraft = {
  executionSnapshot?: CorrectionExecutionSnapshot;
  images: ImageInput[];
  originalImages: ImageInput[];
  transcription: string | null;
  subjectImages: ImageInput[];
  subjectTranscription: string | null;
  proposal: GradingProposal | null;
  review: ReviewedCriterion[];
  copyAnnotations?: CopyAnnotation[];
  teacherQuestions: string;
  studentLabel: string;
  studentIdentity: StudentIdentity | null;
  currentCorrectionId: string | null;
  isFinalized: boolean;
  reviewMessage: string;
  detectTeacherAnnotations: boolean;
  teacherAnnotations?: string;
  scientificDiagramAnalysis: ScientificDiagramAnalysis | null;
  scientificPageClassifications: ScientificPageClassification[] | null;
  manualRotationAngles?: Record<number, number>;
  annotationInkColor?: TeacherAnnotationInkColor;
  annotationInkColorApplied?: boolean;
};

export interface AppServices {
  voiceNotebook?: VoiceNotebookPort;
  radarPromotions?: RadarPromotions;
  workspacePreferencesStorage: WorkspacePreferencesStorage;
  evaluationVision?: EvaluationVisionGateway;
  service: CorrectionWorkspaceService;
  archiveService: LocalCorrectionService;
  evaluationService: ModelEvaluationService;
  backgroundCorrectionService?: BackgroundCorrectionService;
  diagramAnalysisService: ScientificDiagramAnalysisService;
  diagramLabArchive?: DiagramLabArchiveRepository;
  storageDiagnosticsService?: StorageDiagnosticsService;
  releasePilotModels?: PilotModelMemoryRelease;
  publishedExecutionProfiles?: PublishedExecutionProfiles;
  operationalStorage?: OperationalConfigurationStorage;
  experimentalLab?: ExperimentalLabRepository;
}
