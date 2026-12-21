import type { ResponsesRoundMetrics, SharedResponsesParent } from '../../shared/domain/sharedResponsesContext.ts';
import type { AiModelOption } from '../../shared/domain/aiModelProfiles.ts';
import type { CorrectionMethod } from '../../shared/domain/correctionMethod.ts';
import type { TeacherAnnotationReviewCandidate, TeacherAnnotationReviewDecision } from '../domain/teacherAnnotations.ts';
import type { ImageInput } from '../../shared/domain/imageInput.ts';
export type { ImageInput } from '../../shared/domain/imageInput.ts';

export interface GradingRequest {
  scheduleAiCall?: import('../../shared/domain/aiCallScheduling.ts').ScheduleAiCall;
  aiCallKind?: import('../../shared/domain/aiCallScheduling.ts').AiCallKind;
  gradingTarget?: import('../../shared/ports/gradingDiagnostics.ts').GradingTarget;
  question: string;
  rubric: string;
  images?: ImageInput[];
  /** Original copy page numbers represented by images after routing. */
  pageNumbers?: number[];
  /** Total number of pages in the original copy, including pages routed elsewhere. */
  totalPageCount?: number;
  /** Untouched/original pages used only to identify teacher marks; never used for student grading. */
  teacherAnnotationImages?: ImageInput[];
  /** Original page numbers corresponding to teacherAnnotationImages after diagram/text routing. */
  teacherAnnotationPageNumbers?: number[];
  /** Reference subject pages, distinct from the student's handwritten answer pages. */
  subjectImages?: ImageInput[];
  /** Reuse the locally extracted reference subject when grading again. */
  subjectTranscription?: string;
  /** Reuse a previously extracted local transcription to rerun grading without vision inference. */
  transcription?: string;
  /** Identify the student once from the first-page header before transcribing the copy. */
  identifyStudent?: boolean;
  /** Original first page for identity extraction, even when it is not routed to text grading. */
  identityImage?: ImageInput;
  /** Stop after local image transcription for an independent Vision benchmark. */
  visionOnly?: boolean;
  /** Diagnostic-only experiment: native D1/D3 scores the images directly, with no copy OCR. */
  directVisualDecision?: boolean;
  /** Diagnostic lab only: grade directly from the diagram image with the generative model, without OCR. */
  directGenerativeVision?: boolean;
  /** A teacher correction may repeat a capped generation once with more output space. */
  retryDiagramGenerationLimit?: boolean;
  diagramConversation?: { responseId?: string; adaptive?: import("../../shared/domain/adaptiveDiagramZoom.ts").AdaptiveInspection };
  sharedDiagramParent?: SharedResponsesParent;
  syntheticDiagramExperiment?: boolean;
  localSharedDiagramContext?: boolean;
  onResponsesRound?: (round: ResponsesRoundMetrics) => void;
  prepareDiagramPages?: () => Promise<ImageInput[]>;
  diagramImageHints?: () => Promise<string>;
  diagramCriterionLabel?: string;
  reviewDiagramFacts?: boolean;
  /** Attempt ordinal for a criterion-local retry; included in local network diagnostics. */
  diagramCriterionAttempt?: number;
  /** Read only the reference subject with the dedicated subject prompt, without transcribing or grading a copy. */
  subjectOnly?: boolean;
  /** Reference preparation may include an existing teacher answer key; transcribe it literally. */
  referenceIncludesCorrection?: boolean;
  detectTeacherAnnotations?: boolean;
  /** Keep the analysis model warm between background criteria; false unloads it after this call. */
}

export interface DiagnosticModelResult {
  /** Vision/transcription, independent grading model, or arbitration result. */
  kind: 'vision' | 'model' | 'arbitrator';
  stage?: 'reading' | 'analysis' | 'arbitration';
  /** Identifies specialist Vision calls in observability without changing the normal stage metrics. */
  purpose?: 'scientific-diagram-classification' | 'scientific-diagram-analysis' | 'student-identity';
  model: string;
  /** Stable versioned prompt identity for reproducible local evaluations. */
  promptId?: string;
  promptVersion?: number;
  targetIndex?: number;
  /** Legacy standalone prompt preview. New traces keep the full sanitized request in requestPayload. */
  requestPrompt?: string;
  /** Effective non-sensitive provider settings; never contains image bytes or endpoint credentials. */
  requestMetadata?: { provider?: 'ollama' | 'openai-compatible'; endpoint?: string; transport?: import('../../shared/domain/lmStudioTransport.ts').AiTransport | 'system-one'; reasoningControl?: 'default' | 'on' | 'off'; stream: boolean; think: boolean; thinkLevel?: string; format?: 'json' | 'json-schema'; imageCount: number; keepAlive: string | number; options: { contextTokens: number; generationTokenLimit: number; temperature?: number; topP?: number; topK?: number; stop?: string[]; repeatPenalty?: number; frequencyPenalty?: number } };
  /** Sanitized JSON preview of the exact provider request; image bytes and credentials are always redacted. */
  requestPayload?: string;
  /** Raw response content returned by the model, including partial output when available. */
  raw: string;
  /** Provider/network failure associated with this exact request, when the call did not complete. */
  error?: string;
  /** Wall-clock duration for diagnostics only (may include system sleep). */
  elapsedMs: number;
  /** Completed native Ollama total_duration, converted from nanoseconds to milliseconds. */
  providerDurationMs?: number;
  /** Usage reported by Ollama's final streaming event; absent when unsupported. */
  promptTokens?: number;
  cachedPromptTokens?: number;
  generatedTokens?: number;
  totalTokens?: number;
  promptEvaluationMs?: number;
  generationMs?: number;
  loadMs?: number;
  tokensPerSecond?: number;
  /** Ollama's explicit termination reason (for example `stop` or `length`). */
  doneReason?: string;
  localJsonRepair?: import('../../shared/domain/modelJson.ts').ModelJsonRepair;
  /** True when Ollama emitted a separate message.thinking stream; its content is never exposed as the grading answer. */
  thinkingPresent?: boolean;
  /** Context window requested for this Ollama call. */
  contextTokens?: number;
  /** Maximum number of generated tokens requested for this Ollama call. */
  generationTokenLimit?: number;
  /** Number of sequential Ollama requests represented by this aggregated diagnostic result. */
  requestCount?: number;
}

export type DiagnosticStrategy = 'single' | 'compare' | 'arbitrate';

export interface CriterionAnalysisUpdate {
  criterionId: string;
  index: number;
  total: number;
  attempt: number;
  status: 'started' | 'retrying' | 'completed' | 'failed';
  proposal?: import('../domain/grading.ts').CriterionProposal;
  error?: string;
}

export type GradingProgressEvent =
  | { type: 'phase'; phase: 'preparation' | 'reading' | 'grading' }
  | { type: 'page'; pageIndex: number; pageTotal: number; status: 'started' | 'completed' | 'doubtful' }
  | { type: 'criterion'; criterionIndex: number; criterionTotal: number; status: CriterionAnalysisUpdate['status'] }
  | { type: 'model-load'; role: 'reading' | 'analysis'; durationMs: number }
  | { type: 'first-token'; role: 'reading' | 'analysis'; pageIndex?: number };

export interface GradingProvider {
  /** Optional for providers accepting the original pixels directly. Browser-backed providers supply both operations. */
  prepareVisionPages?(images: readonly ImageInput[], signal?: AbortSignal): Promise<ImageInput[]>;
  arrowContext?(images: readonly ImageInput[], pageNumbers?: number[], signal?: AbortSignal): Promise<string>;
  probeDiagramModel?(signal?: AbortSignal, onRound?: (round: ResponsesRoundMetrics) => void): Promise<void>;
  prepareDiagramContext?(images: ImageInput[], signal?: AbortSignal): Promise<string | undefined>;
  prepareSharedDiagramParent?(input: { images: ImageInput[]; question: string; hints: string },
    signal?: AbortSignal, onRound?: (round: ResponsesRoundMetrics) => void): Promise<SharedResponsesParent>;
  readonly id: string;
  generate(request: GradingRequest, onChunk?: (chunk: string) => void, onStage?: (stage: 'reading' | 'grading') => void, onTranscription?: (transcription: string, kind?: 'copy' | 'subject' | 'annotations' | 'warning' | 'identity') => void, onDiagnosticResult?: (result: DiagnosticModelResult) => void, onCriterionUpdate?: (update: CriterionAnalysisUpdate) => void, onTeacherAnnotationReview?: (candidates: TeacherAnnotationReviewCandidate[]) => Promise<TeacherAnnotationReviewDecision[]>, onProgress?: (event: GradingProgressEvent) => void, signal?: AbortSignal): Promise<string>;
}

export interface GradingModelSettings {
  textCriteriaExecution?: import('../domain/personalCorrectionMethod.ts').TextCriteriaExecution;
  decisionConnection?: import('../domain/operationalConfiguration.ts').OperationalInferenceSettings['decisionConnection'];
  executionSnapshot?: import('../domain/operationalConfiguration.ts').CorrectionExecutionSnapshot;
  sharedResponsesCorrection?: boolean;
  callScheduling?: import('../../shared/domain/aiCallScheduling.ts').AiCallScheduling;
  multimodalPrefixMode?: import('../../shared/domain/multimodalPrefix.ts').MultimodalPrefixMode;
  diagramGranularity?: import('../../shared/domain/criterionConcurrency.ts').DiagramGranularity;
  criterionConcurrency?: import('../../shared/domain/criterionConcurrency.ts').CriterionLevel | 'auto';
  endpoint: string;
  /** Route chat calls through an OpenAI Chat Completions compatible endpoint. */
  apiCompatible?: boolean;
  /** Instruct models can reject even reasoning_effort: none. */
  omitReasoningParameter?: boolean;
  /** Enable the on-demand original-image zoom tool for native LM Studio diagram correction. */
  traceResponses?: boolean;
  smartZoom?: boolean;
  detailedJustifications?: boolean;
  smartZoomBudget?: number;
  smartZoomCopyBudget?: number;
  smartZoomRejections?: number;
  inspectionConcurrency?: 1 | 2 | 4 | 8;
  hybridVisualLogprobs?: boolean;
  hybridVisualChoice?: boolean;
  /** Native LM Studio Chat context. Absent lets the server decide. */
  contextLength?: number;
  /** Optional bearer token, never included in diagnostic metadata. */
  apiKey?: string;
  /** Legacy single-model mode remains supported for existing integrations. */
  model?: string;
  /** Vision-capable model used only to transcribe each page locally. */
  visionModel?: string;
  /** Optional prompt override; auto selects OCR-specialized or general vision instructions. */
  transcriptionPromptMode?: 'auto' | 'ocr' | 'general';
  /** Repetition penalty used for all local document transcription requests. */
  transcriptionRepeatPenalty?: number;
  /** OpenAI-compatible server parameter used for the repetition penalty. */
  transcriptionPenaltyParameter?: 'none' | 'frequency_penalty' | 'repeat_penalty';
  transcriptionFrequencyPenalty?: number;
  /** Maximum transcription tokens, capped at 2048. */
  transcriptionTokenLimit?: number;
  /** Text model used to grade the transcription against the rubric. */
  analysisModel?: string;
  /** Enable thinking for the analysis model (teacher workflow remains boolean). */
  thinking?: boolean;
  /** Optional model-native level detected for a scientific diagram lab run. */
  thinkingLevel?: string;
  gradingOutputTokens?: number;
  /** Overrides are omitted entirely when no value is specified. */
  analysisTemperature?: number;
  analysisTopP?: number;
  analysisTopK?: number;
  /** Evaluate one rubric criterion per sequential analysis request instead of sending the whole rubric at once. */
  criterionByCriterion?: boolean;
  /** Assessment policy: absent means the historic generative algorithm. */
  correctionMethod?: CorrectionMethod;
  /** Experimental multi-model evaluation, enabled only from the diagnostic UI. */
  diagnosticStrategy?: DiagnosticStrategy | 'arbitrate-only';
  /** Previously captured model outputs for rerunning arbitration without repeating analysis. */
  diagnosticFirstResult?: string;
  diagnosticSecondResult?: string;
  secondAnalysisModel?: string;
  arbitratorModel?: string;
  /** Automatically process queued copies after import; enabled by default. */
  autoBackgroundCorrection?: boolean;
}

export type DiscoveredModel = AiModelOption;
