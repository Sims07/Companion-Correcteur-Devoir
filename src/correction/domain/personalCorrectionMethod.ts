import { criterionLevels, type CriterionLevel } from '../../ai-engine/api/execution.ts';
import { type ExecutionProfile, type ExecutionStrategy, type InferenceParameters, type PublishedMethod } from '../../ai-engine/api/profile.ts';

export const personalWorkloads = ['standard', 'diagram'] as const;
export type PersonalWorkload = typeof personalWorkloads[number];
export const personalStrategies = {
  standard: ['generative', 'decision', 'visual-decision'],
  diagram: ['generative', 'hybrid-choice', 'hybrid-logprobs'],
} as const satisfies Record<PersonalWorkload, readonly ExecutionStrategy[]>;

export interface TextCriteriaExecution {
  concurrency: CriterionLevel;
  sharedContext: boolean;
}

export interface PersonalCorrectionMethod {
  enabled: boolean;
  strategy: ExecutionStrategy;
  concurrency: ExecutionProfile['concurrency'];
  scheduling: ExecutionProfile['scheduling'];
  granularity: ExecutionProfile['granularity'];
  parameters: InferenceParameters;
}

export const personalMethodDefaults: PersonalCorrectionMethod = {
  enabled: false, strategy: 'generative', concurrency: 1, scheduling: 'continuous', granularity: 'auto', parameters: {},
};

export const personalNumericSettings = {
  contextLength: { min: 1, max: Number.MAX_SAFE_INTEGER, step: 1 },
  outputTokens: { min: 1, max: Number.MAX_SAFE_INTEGER, step: 1 },
  temperature: { min: 0, max: 2, step: 0.01 },
  topP: { min: 0.01, max: 1, step: 0.01 },
  topK: { min: 1, max: 1000, step: 1 },
  zoomBudget: { min: 1, max: 10, step: 1 },
  smartZoomCopyBudget: { min: 1, max: 100, step: 1 },
  smartZoomRejections: { min: 1, max: 10, step: 1 },
  transcriptionTokenLimit: { min: 128, max: 2048, step: 1 },
  transcriptionRepeatPenalty: { min: 1, max: 2, step: 0.01 },
  transcriptionFrequencyPenalty: { min: 0, max: 2, step: 0.01 },
} as const satisfies Partial<Record<keyof InferenceParameters, { min: number; max: number; step: number }>>;

export const personalBooleanSettings = ['thinking', 'omitReasoningParameter', 'detailedJustifications', 'smartZoom',
  'sharedContext', 'historicalZoom', 'independentDiagramContext', 'reviewDiagramFacts', 'criterionByCriterion'] as const;
export const personalChoiceSettings = {
  reasoningEffort: ['on', 'low', 'medium', 'high'],
  prefixMode: ['parallel', 'first-useful', 'sequential'],
  inspectionConcurrency: [1, 2, 4, 8],
  transcriptionPromptMode: ['auto', 'ocr', 'general'],
  transcriptionPenaltyParameter: ['none', 'frequency_penalty', 'repeat_penalty'],
} as const satisfies Partial<{ [K in keyof InferenceParameters]: readonly NonNullable<InferenceParameters[K]>[] }>;

export function inOptions<T>(options: readonly T[], value: unknown): value is T {
  return (options as readonly unknown[]).includes(value);
}

/** Only inference options are persisted here, never a URL, authentication or model identity. */
export function readPersonalMethod(value: unknown, workload: PersonalWorkload): PersonalCorrectionMethod | undefined {
  if (!value || typeof value !== 'object') return;
  const item = value as Partial<PersonalCorrectionMethod>;
  const source = item.parameters ?? {};
  const parameters = Object.fromEntries([
    ...personalBooleanSettings.flatMap(key => typeof source[key] === 'boolean' ? [[key, source[key]]] : []),
    ...(Object.keys(personalNumericSettings) as (keyof typeof personalNumericSettings)[]).flatMap(key => {
      const field = personalNumericSettings[key];
      const n = source[key];
      return typeof n === 'number' && n >= field.min && n <= field.max && (field.step !== 1 || Number.isSafeInteger(n)) ? [[key, n]] : [];
    }),
    ...(Object.keys(personalChoiceSettings) as (keyof typeof personalChoiceSettings)[]).flatMap(key =>
      inOptions(personalChoiceSettings[key] as readonly (string | number)[], source[key]) ? [[key, source[key]]] : []),
  ]) as InferenceParameters;
  const strategy = inOptions<ExecutionStrategy>(personalStrategies[workload], item.strategy) ? item.strategy : undefined;
  return { enabled: item.enabled === true && strategy !== undefined,
    strategy: strategy ?? 'generative',
    concurrency: item.concurrency === 'auto' || inOptions(criterionLevels, item.concurrency) ? item.concurrency : 1,
    scheduling: item.scheduling === 'synchronized-waves' ? item.scheduling : 'continuous',
    granularity: item.granularity === 'criterion' || item.granularity === 'subcriterion' ? item.granularity : 'auto',
    parameters };
}

export function personalCandidate(workload: PersonalWorkload, value?: PersonalCorrectionMethod): PublishedMethod | undefined {
  if (!value?.enabled) return;
  const { strategy, scheduling, concurrency, granularity } = value;
  const parameters = { ...value.parameters };
  if (workload === 'standard') {
    for (const key of ['smartZoom', 'zoomBudget', 'smartZoomCopyBudget', 'smartZoomRejections',
      'inspectionConcurrency', 'prefixMode', 'historicalZoom',
      'independentDiagramContext', 'reviewDiagramFacts'] as const) delete parameters[key];
  }
  if (strategy === 'decision' || strategy === 'visual-decision') {
    for (const key of ['thinking', 'reasoningEffort', 'omitReasoningParameter', 'detailedJustifications',
      'contextLength', 'outputTokens', 'temperature', 'topP', 'topK', 'sharedContext'] as const) delete parameters[key];
  }
  if (!parameters.thinking) delete parameters.reasoningEffort;
  const hybrid = strategy === 'hybrid-choice' || strategy === 'hybrid-logprobs';
  return { revision: 'personal-' + workload + '-v1', label: 'Réglages personnels',
    profile: { version: 1, validatedWorkload: workload, roles: {}, strategy,
      scheduling: workload === 'diagram' ? scheduling : 'continuous', concurrency: workload === 'diagram' || strategy === 'generative' && concurrency !== 'auto' ? concurrency : 1,
      granularity: workload === 'diagram' ? granularity : 'criterion', parameters,
      fallback: hybrid ? 'generate-on-abstention' : 'none', required: [] } };
}
