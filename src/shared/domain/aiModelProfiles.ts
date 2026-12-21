import { parseMultimodalPrefixMode } from './multimodalPrefix.ts';
import { parseZoomBudget } from './smartZoomBudget.ts';
import { DEFAULT_CORRECTION_METHOD, parseCorrectionMethod, type CorrectionMethod } from './correctionMethod.ts';

export type AiModelStrategy = 'single' | 'compare' | 'arbitrate';
export type AnalysisReasoningEffort = 'on' | 'low' | 'medium' | 'high';

export interface AiModelOption {
  name: string;
  label?: string;
  decision?: boolean;
  /** Recognized by identifier, not confirmed by the native catalogue. */
  decisionInferred?: boolean;
  vision?: boolean;
  tools?: boolean;
  reasoningOptions?: string[];
}

/** Old boolean Thinking profiles retain the medium level. */
export function parseAnalysisReasoningEffort(value: unknown): AnalysisReasoningEffort {
  return value === 'on' || value === 'low' || value === 'high' ? value : 'medium';
}

/** Optional context; absence delegates to LM Studio. No universal model minimum. */
export function parseModelContextLength(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

export function parseGradingOutputTokens(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

/** Absence of an override preserves the inference backend's model defaults. */
export function analysisSamplingSettings(value: {
  analysisTemperature?: unknown; analysisTopP?: unknown; analysisTopK?: unknown;
}): { analysisTemperature?: number; analysisTopP?: number; analysisTopK?: number } {
  const { analysisTemperature: temperature, analysisTopP: topP, analysisTopK: topK } = value;
  return {
    ...(typeof temperature === 'number' && Number.isFinite(temperature) && temperature >= 0 && temperature <= 2 ? { analysisTemperature: temperature } : {}),
    ...(typeof topP === 'number' && Number.isFinite(topP) && topP > 0 && topP <= 1 ? { analysisTopP: topP } : {}),
    ...(typeof topK === 'number' && Number.isSafeInteger(topK) && topK >= 1 && topK <= 1000 ? { analysisTopK: topK } : {}),
  };
}

export interface AiModelConfiguration {
  historicalZoom?: boolean;
  independentDiagramContext?: boolean;
  reviewDiagramFacts?: boolean;
  sharedResponsesLab?: boolean;
  sharedResponsesCorrection?: boolean;
  callScheduling?: import('./aiCallScheduling.ts').AiCallScheduling;
  detailedJustifications?: boolean;
  multimodalPrefixMode?: import('./multimodalPrefix.ts').MultimodalPrefixMode;
  diagramGranularity?: import('./criterionConcurrency.ts').DiagramGranularity;
  criterionConcurrency?: import('./criterionConcurrency.ts').CriterionLevel | 'auto';
  endpoint: string;
  apiCompatible: boolean;
  apiKey: string;
  visionModel: string;
  transcriptionTokenLimit: number;
  transcriptionPromptMode: 'auto' | 'ocr' | 'general';
  transcriptionRepeatPenalty: number;
  transcriptionPenaltyParameter: 'none' | 'frequency_penalty' | 'repeat_penalty';
  transcriptionFrequencyPenalty: number;
  /** Resolved correction model, retained for existing pipelines and exports. */
  analysisModel: string;
  /** Models are remembered independently when switching correction families. */
  generativeModel?: string;
  decisionModel?: string;
  secondAnalysisModel: string;
  arbitratorModel: string;
  diagnosticStrategy: AiModelStrategy;
  analysisThinking: boolean;
  gradingOutputTokens?: number;
  /** Optional generative analysis sampling settings, never applied to OCR. */
  analysisTemperature?: number;
  analysisTopP?: number;
  analysisTopK?: number;
  /** Chat Completions effort when Thinking is enabled. */
  analysisReasoningEffort?: AnalysisReasoningEffort;
  /** Explicitly omit reasoning controls for incompatible Instruct models. */
  omitReasoningParameter?: boolean;
  /** Only sent on LM Studio /api/v1/chat; undefined = server default. */
  contextLength?: number;
  criterionByCriterion: boolean;
  /** Allow a vision LLM to request local high-resolution crops per rubric criterion. */
  smartZoom?: boolean;
  smartZoomBudget?: number;
  smartZoomCopyBudget?: number;
  smartZoomRejections?: number;
  inspectionConcurrency?: 1 | 2 | 4 | 8;
  /** Opt-in experimental shortcut for direct scientific diagram grading only. */
  hybridVisualLogprobs?: boolean;
  hybridVisualChoice?: boolean;
  /** Copy assessment policy, independent of the diagnostic comparison strategy. */
  correctionMethod: CorrectionMethod;
}

export interface AiModelProfile {
  id: string;
  name: string;
  mode: AiModelStrategy;
  configuration: AiModelConfiguration;
  updatedAt: string;
}

export const defaultAiModelConfiguration: AiModelConfiguration = {
  endpoint: 'http://localhost:11434', apiCompatible: false, apiKey: '', visionModel: '', transcriptionTokenLimit: 2048, transcriptionPromptMode: 'auto', transcriptionRepeatPenalty: 1.05, transcriptionPenaltyParameter: 'none', transcriptionFrequencyPenalty: 0, analysisModel: '', secondAnalysisModel: '', arbitratorModel: '', diagnosticStrategy: 'single', analysisThinking: false, analysisReasoningEffort: 'medium', omitReasoningParameter: false, criterionByCriterion: true, correctionMethod: DEFAULT_CORRECTION_METHOD,
};

// The old parser must not redirect a stored profile or its credentials.
export const newLocalConfiguration: AiModelConfiguration = {
  ...defaultAiModelConfiguration, endpoint: 'http://localhost:1234/api/v1/chat', apiCompatible: true,
};

export function readInitialConfiguration(raw: string | null): AiModelConfiguration {
  return raw ? parseAiModelConfiguration(raw) : { ...newLocalConfiguration };
}

function isStrategy(value: unknown): value is AiModelStrategy { return value === 'single' || value === 'compare' || value === 'arbitrate'; }

export function parseAiModelConfiguration(raw: string | null): AiModelConfiguration {
  if (!raw) return { ...defaultAiModelConfiguration };
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object') return { ...defaultAiModelConfiguration };
    const candidate = value as Partial<AiModelConfiguration>;
    const gradingOutputTokens = parseGradingOutputTokens(candidate.gradingOutputTokens);
    const multimodalPrefixMode = parseMultimodalPrefixMode(candidate.multimodalPrefixMode);
    // Migrate the former application default (frequency_penalty=0.5) to a neutral setting.
    const migrateLegacyPenaltyDefault = candidate.transcriptionPenaltyParameter === 'frequency_penalty' && candidate.transcriptionFrequencyPenalty === 0.5;
    return {
      endpoint: typeof candidate.endpoint === 'string' && candidate.endpoint.trim() ? candidate.endpoint : defaultAiModelConfiguration.endpoint,
      apiCompatible: candidate.apiCompatible === true,
      apiKey: typeof candidate.apiKey === 'string' ? candidate.apiKey : '',
      visionModel: typeof candidate.visionModel === 'string' ? candidate.visionModel : '',
      transcriptionTokenLimit: typeof candidate.transcriptionTokenLimit === 'number' && Number.isFinite(candidate.transcriptionTokenLimit) ? Math.min(2048, Math.max(128, Math.floor(candidate.transcriptionTokenLimit))) : 2048,
      transcriptionPromptMode: candidate.transcriptionPromptMode === 'ocr' || candidate.transcriptionPromptMode === 'general' ? candidate.transcriptionPromptMode : 'auto',
      transcriptionRepeatPenalty: typeof candidate.transcriptionRepeatPenalty === 'number' && Number.isFinite(candidate.transcriptionRepeatPenalty) ? Math.min(2, Math.max(1, candidate.transcriptionRepeatPenalty)) : 1.05,
      transcriptionPenaltyParameter: migrateLegacyPenaltyDefault ? 'none' : candidate.transcriptionPenaltyParameter === 'repeat_penalty' || candidate.transcriptionPenaltyParameter === 'frequency_penalty' ? candidate.transcriptionPenaltyParameter : 'none',
      transcriptionFrequencyPenalty: migrateLegacyPenaltyDefault ? 0 : typeof candidate.transcriptionFrequencyPenalty === 'number' && Number.isFinite(candidate.transcriptionFrequencyPenalty) ? Math.min(2, Math.max(0, candidate.transcriptionFrequencyPenalty)) : defaultAiModelConfiguration.transcriptionFrequencyPenalty,
      analysisModel: typeof candidate.analysisModel === 'string' ? candidate.analysisModel : '',
      ...(typeof candidate.generativeModel === 'string' ? { generativeModel: candidate.generativeModel } : {}),
      ...(typeof candidate.decisionModel === 'string' ? { decisionModel: candidate.decisionModel } : {}),
      secondAnalysisModel: typeof candidate.secondAnalysisModel === 'string' ? candidate.secondAnalysisModel : '',
      arbitratorModel: typeof candidate.arbitratorModel === 'string' ? candidate.arbitratorModel : '',
      diagnosticStrategy: isStrategy(candidate.diagnosticStrategy) ? candidate.diagnosticStrategy : 'single',
      ...(gradingOutputTokens !== undefined ? { gradingOutputTokens } : {}),
      ...analysisSamplingSettings(candidate),
      analysisThinking: candidate.analysisThinking === true,
      analysisReasoningEffort: parseAnalysisReasoningEffort(candidate.analysisReasoningEffort),
      omitReasoningParameter: candidate.omitReasoningParameter === true,
      ...(parseModelContextLength(candidate.contextLength) !== undefined ? { contextLength: parseModelContextLength(candidate.contextLength) } : {}),
      ...(candidate.criterionConcurrency === 'auto' || candidate.criterionConcurrency === 2 || candidate.criterionConcurrency === 4 || candidate.criterionConcurrency === 8 ? { criterionConcurrency: candidate.criterionConcurrency } : {}),
      ...(candidate.callScheduling === 'synchronized-waves' ? { callScheduling: 'synchronized-waves' as const } : {}),
      ...(candidate.sharedResponsesCorrection === true ? { sharedResponsesCorrection: true } : {}),
      ...(candidate.sharedResponsesLab === true ? { sharedResponsesLab: true } : {}),
      ...(multimodalPrefixMode ? { multimodalPrefixMode } : {}),
      ...(candidate.detailedJustifications === true ? { detailedJustifications: true } : {}),
      ...(candidate.diagramGranularity === 'auto' || candidate.diagramGranularity === 'criterion' || candidate.diagramGranularity === 'subcriterion' ? { diagramGranularity: candidate.diagramGranularity } : {}),
      criterionByCriterion: candidate.criterionByCriterion !== false,
      ...(candidate.hybridVisualChoice === true ? { hybridVisualChoice: true }
        : candidate.hybridVisualLogprobs === true ? { hybridVisualLogprobs: true } : {}),
      ...(typeof candidate.smartZoom === 'boolean' ? { smartZoom: candidate.smartZoom } : {}),
      ...adaptiveZoomLimits(candidate),
      ...(parseZoomBudget(candidate.smartZoomBudget) !== undefined ? { smartZoomBudget: parseZoomBudget(candidate.smartZoomBudget) } : {}),
      correctionMethod: parseCorrectionMethod(candidate.correctionMethod),
    };
  } catch { return { ...defaultAiModelConfiguration }; }
}

function isConfiguration(value: unknown): value is AiModelConfiguration {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<AiModelConfiguration>;
  if (candidate.generativeModel !== undefined && typeof candidate.generativeModel !== 'string') return false;
  if (candidate.decisionModel !== undefined && typeof candidate.decisionModel !== 'string') return false;
  return typeof candidate.endpoint === 'string' && (candidate.apiCompatible === undefined || typeof candidate.apiCompatible === 'boolean') && (candidate.apiKey === undefined || typeof candidate.apiKey === 'string') && typeof candidate.visionModel === 'string' && (candidate.transcriptionTokenLimit === undefined || typeof candidate.transcriptionTokenLimit === 'number') && (candidate.transcriptionPromptMode === undefined || candidate.transcriptionPromptMode === 'auto' || candidate.transcriptionPromptMode === 'ocr' || candidate.transcriptionPromptMode === 'general') && (candidate.transcriptionRepeatPenalty === undefined || typeof candidate.transcriptionRepeatPenalty === 'number') && (candidate.transcriptionPenaltyParameter === undefined || candidate.transcriptionPenaltyParameter === 'none' || candidate.transcriptionPenaltyParameter === 'frequency_penalty' || candidate.transcriptionPenaltyParameter === 'repeat_penalty') && (candidate.transcriptionFrequencyPenalty === undefined || typeof candidate.transcriptionFrequencyPenalty === 'number') && typeof candidate.analysisModel === 'string' &&
    typeof candidate.secondAnalysisModel === 'string' && typeof candidate.arbitratorModel === 'string' && isStrategy(candidate.diagnosticStrategy) && typeof candidate.analysisThinking === 'boolean' && (candidate.analysisReasoningEffort === undefined || candidate.analysisReasoningEffort === 'on' || candidate.analysisReasoningEffort === 'low' || candidate.analysisReasoningEffort === 'medium' || candidate.analysisReasoningEffort === 'high') && (candidate.omitReasoningParameter === undefined || typeof candidate.omitReasoningParameter === 'boolean') && (candidate.contextLength === undefined || parseModelContextLength(candidate.contextLength) !== undefined) && (candidate.criterionByCriterion === undefined || typeof candidate.criterionByCriterion === 'boolean') && (candidate.hybridVisualLogprobs === undefined || typeof candidate.hybridVisualLogprobs === 'boolean') && (candidate.hybridVisualChoice === undefined || typeof candidate.hybridVisualChoice === 'boolean') && (candidate.smartZoom === undefined || typeof candidate.smartZoom === 'boolean') && (candidate.correctionMethod === undefined || candidate.correctionMethod === 'generative' || candidate.correctionMethod === 'decision' || candidate.correctionMethod === 'visual-decision');
}

function adaptiveZoomLimits(value: Partial<AiModelConfiguration>) {
  const valid = (n: unknown, max: number) => typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= max;
  return {
    ...([1, 2, 4, 8].includes(value.inspectionConcurrency ?? 0) ? { inspectionConcurrency: value.inspectionConcurrency } : {}),
    ...(valid(value.smartZoomCopyBudget, 100) ? { smartZoomCopyBudget: value.smartZoomCopyBudget } : {}),
    ...(valid(value.smartZoomRejections, 10) ? { smartZoomRejections: value.smartZoomRejections } : {}),
  };
}

export function parseAiModelProfiles(raw: string | null): AiModelProfile[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.filter((item): item is AiModelProfile => Boolean(item) && typeof item === 'object' && typeof item.id === 'string' &&
      typeof item.name === 'string' && item.name.trim().length > 0 && isStrategy(item.mode) && isConfiguration(item.configuration) && typeof item.updatedAt === 'string')
      .map((item) => {
        const legacyConfiguration = { ...item.configuration } as AiModelConfiguration & { detectTeacherAnnotations?: boolean; regionsEnabled?: boolean; regionsModel?: string };
        delete legacyConfiguration.detectTeacherAnnotations;
        delete legacyConfiguration.regionsEnabled;
        delete legacyConfiguration.regionsModel;
        const rest = { ...legacyConfiguration };
        delete rest.analysisTemperature;
        delete rest.analysisTopP;
        delete rest.analysisTopK;
        delete rest.smartZoomBudget;
        delete rest.smartZoomCopyBudget;
        delete rest.smartZoomRejections;
        delete rest.inspectionConcurrency;
        Object.assign(rest, adaptiveZoomLimits(legacyConfiguration));
        if (rest.callScheduling !== 'synchronized-waves') delete rest.callScheduling;
        if (rest.sharedResponsesCorrection !== true) delete rest.sharedResponsesCorrection;
        if (rest.sharedResponsesLab !== true) delete rest.sharedResponsesLab;
        if (rest.detailedJustifications !== true) delete rest.detailedJustifications;
        if (!parseMultimodalPrefixMode(rest.multimodalPrefixMode)) delete rest.multimodalPrefixMode;
        if (rest.diagramGranularity !== 'auto' && rest.diagramGranularity !== 'criterion' && rest.diagramGranularity !== 'subcriterion') delete rest.diagramGranularity;
        const configuration: AiModelConfiguration = { ...defaultAiModelConfiguration, ...rest, ...analysisSamplingSettings(legacyConfiguration), gradingOutputTokens: parseGradingOutputTokens(legacyConfiguration.gradingOutputTokens), analysisReasoningEffort: parseAnalysisReasoningEffort(legacyConfiguration.analysisReasoningEffort), correctionMethod: parseCorrectionMethod(legacyConfiguration.correctionMethod) };
        const zoomBudget = parseZoomBudget(legacyConfiguration.smartZoomBudget);
        if (zoomBudget !== undefined) configuration.smartZoomBudget = zoomBudget;
        // Do not add a new field when migrating legacy saved profiles: deleting
        // another profile must not rewrite otherwise untouched configuration JSON.
        if (legacyConfiguration.omitReasoningParameter === undefined) delete configuration.omitReasoningParameter;
        if (legacyConfiguration.contextLength === undefined) delete configuration.contextLength;
        if (configuration.transcriptionPenaltyParameter === 'frequency_penalty' && configuration.transcriptionFrequencyPenalty === 0.5) {
          configuration.transcriptionPenaltyParameter = 'none';
          configuration.transcriptionFrequencyPenalty = 0;
        }
        return { ...item, configuration };
      });
  } catch { return []; }
}

export function upsertAiModelProfile(profiles: AiModelProfile[], profile: AiModelProfile): AiModelProfile[] {
  if (!profiles.some((item) => item.id === profile.id)) return [...profiles, profile];
  return profiles.map((item) => item.id === profile.id ? profile : item);
}

/** Remove only saved profiles. Active editor settings and evaluation archives
 * live elsewhere; callers persist the returned list in one localStorage write. */
export function removeAiModelProfiles(
  profiles: readonly AiModelProfile[], profileIds: readonly string[],
): AiModelProfile[] {
  const toRemove = new Set(profileIds);
  if (toRemove.size === 0) return [...profiles];
  return profiles.filter((profile) => !toRemove.has(profile.id));
}

/** Backwards-compatible single profile deletion. */
export function removeAiModelProfile(profiles: AiModelProfile[], profileId: string): AiModelProfile[] {
  return removeAiModelProfiles(profiles, [profileId]);
}

/** Legacy analysis models keep their declared family; OCR is never guessed to be a generator. */
export function aiModelRoles(configuration: Pick<AiModelConfiguration, 'analysisModel' | 'correctionMethod' | 'generativeModel' | 'decisionModel'>) {
  return {
    generativeModel: configuration.generativeModel ?? (configuration.correctionMethod === 'generative' ? configuration.analysisModel : ''),
    decisionModel: configuration.decisionModel ?? (configuration.correctionMethod !== 'generative' ? configuration.analysisModel : ''),
  };
}

export function correctionModelFor(method: CorrectionMethod, roles: { generativeModel: string; decisionModel: string }): string {
  return method === 'generative' ? roles.generativeModel : roles.decisionModel;
}
