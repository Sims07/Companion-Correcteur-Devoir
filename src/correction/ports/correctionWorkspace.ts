import type { DirectRubricPage } from '../domain/directRubricRead.ts';
import type { VisualLogprobProbe } from '../../shared/ports/visualLogprobProbe.ts';
import type { CopyAnnotation, CopyAnnotationPage, CopyPdfRubricRow } from '../domain/copyAnnotationFeature.ts';
import type { CopyAnnotationCriterion } from '../domain/copyAnnotationSuggestions.ts';
import type { ContractPreparation, ContractSources } from '../domain/contractPreparation.ts';
import type { ImageInput, GradingProvider, DiscoveredModel, GradingModelSettings } from './aiProvider.ts';
import type { Rubric } from '../domain/rubric.ts';
import type { TeacherAnnotationInkColor } from '../domain/teacherAnnotationColor.ts';

export interface CopyAnnotationModelSettings {
  endpoint: string;
  model: string;
  apiCompatible: boolean;
  apiKey: string;
  thinking?: boolean;
  thinkingLevel?: GradingModelSettings['thinkingLevel'];
  omitReasoningParameter?: boolean;
}

export type CopyAnnotationGenerationPhase = 'preparing' | 'waiting' | 'receiving' | 'validating';

export interface CopyAnnotationPdfInput {
  assignmentTitle: string;
  studentLabel: string;
  score: number;
  maximum: number;
  finalized: boolean;
  appreciation: string;
  bonusSummary?: string;
  images: readonly ImageInput[];
  annotations: readonly CopyAnnotation[];
  rubricRows?: readonly CopyPdfRubricRow[];
  annotationCriterionPages?: readonly CopyAnnotationPage[];
}

export type RubricImportProgress = {
  stage: 'preparing' | 'sending' | 'vision-reading' | 'structuring' | 'response' | 'parsing' | 'page-complete' | 'complete' | 'cancelled' | 'error';
  message: string;
  /** Exact model content, retained even when JSON or rubric validation fails. */
  rawResponse?: string;
  /** Identifies which local model produced rawResponse. */
  rawResponseStage?: 'vision' | 'analysis';
  page?: number;
  totalPages?: number;
  /** Local trace for one model request; excludes images, credentials and full prompts. */
  diagnosticRun?: {
    kind: 'vision' | 'model';
    model: string;
    promptId?: string;
    promptVersion?: number;
    elapsedMs: number;
    raw: string;
    promptTokens?: number;
    generatedTokens?: number;
    totalTokens?: number;
    doneReason?: string;
    /** Provider/network failure for this exact model request. */
    error?: string;
  };
};

export interface ImportedRubric {
  rubric: Rubric;
  warnings: string[];
}


/** Outbound ports required by the correction workspace. */
export interface GradingModelGateway {
  probeVisualLogprobs?: VisualLogprobProbe;
  probeVisualChoice?: import('../../shared/ports/visualChoiceProbe.ts').VisualChoiceProbe;
  generateCopyAnnotations?(images: readonly ImageInput[], criteria: readonly CopyAnnotationCriterion[],
    settings: CopyAnnotationModelSettings, signal: AbortSignal,
    onPhase: (phase: CopyAnnotationGenerationPhase) => void): Promise<CopyAnnotation[]>;
  prepareQuestionContracts?(rubric: Rubric, sources: ContractSources, settings: GradingModelSettings, onProgress?: (message: string) => void, signal?: AbortSignal): Promise<ContractPreparation>;
  checkReady(settings: GradingModelSettings, signal?: AbortSignal): Promise<void>;
  discoverCompatibleModels?(endpoint: string, token: string, signal?: AbortSignal): Promise<DiscoveredModel[] | undefined>;
  createProvider(settings: GradingModelSettings): GradingProvider;
  readRubricPdfDirectly?(file: File, settings: GradingModelSettings, signal: AbortSignal, onSend: () => void): Promise<DirectRubricPage[]>;
  importRubricImage(images: ImageInput[], settings: GradingModelSettings, onProgress?: (progress: RubricImportProgress) => void, signal?: AbortSignal): Promise<ImportedRubric>;
}

export interface LocalFileGateway {
  exportCopyAnnotationPdf?(copy: CopyAnnotationPdfInput): Promise<Blob>;
  prepareFiles(files: FileList | File[]): Promise<ImageInput[]>;
  /** Rotate a working image locally; callers retain the untouched source image separately. */
  rotateImage(image: ImageInput, clockwiseDegrees: 90 | 180 | 270): Promise<ImageInput>;
  eraseTeacherAnnotationColor(image: ImageInput, color: Exclude<TeacherAnnotationInkColor, 'none'>): Promise<ImageInput>;
  importRubric(file: File): Promise<ImportedRubric>;
}
