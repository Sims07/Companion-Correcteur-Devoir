import type { AiModelConfiguration } from './aiModelProfiles.ts';
import { criterionLevels, type CriterionLevel } from './criterionConcurrency.ts';

type Configuration = Pick<AiModelConfiguration, 'endpoint' | 'analysisModel' | 'apiCompatible' | 'analysisThinking'>
  & Partial<Pick<AiModelConfiguration, 'criterionConcurrency' | 'omitReasoningParameter' | 'contextLength' | 'gradingOutputTokens'
    | 'analysisTemperature' | 'analysisTopP' | 'analysisTopK' | 'detailedJustifications' | 'smartZoom' | 'smartZoomBudget' | 'hybridVisualLogprobs' | 'apiKey'>>
  & { analysisReasoningEffort?: string };

export function concurrencyProfileKey(c: Configuration, criterionCount = 4) {
  return profileKeyForGroups(c, criterionCount >= 8 ? 8 : 4);
}

/** Experimental benchmark exports have their own grouping identity. */
export function concurrencyBenchmarkProfileKey(c: Configuration, groups: 4 | 8 | 16) {
  return profileKeyForGroups(c, groups);
}

function profileKeyForGroups(c: Configuration, groups: 4 | 8 | 16) {
  // Never include bearer credentials, URL credentials or query parameters in storage.
  const url = new URL(c.endpoint);
  // The old v1 measurements used a shared root; do not reuse them for independent images.
  return 'companion:diagram-concurrency:v2:' + JSON.stringify([groups, url.origin, url.pathname, c.apiCompatible,
    c.analysisModel, c.analysisThinking, c.apiCompatible && c.analysisThinking ? c.analysisReasoningEffort : null,
    !!c.omitReasoningParameter, c.contextLength, c.gradingOutputTokens, c.analysisTemperature,
    c.analysisTopP, c.analysisTopK, !!c.smartZoom, c.smartZoom ? c.smartZoomBudget : null, !!c.hybridVisualLogprobs])
    + (c.detailedJustifications ? ':detailed-justifications' : '');
}

export interface CalibrationSample {
  caseId: string; level: CriterionLevel; peak: number; durationMs: number;
  errors: readonly string[]; deviations: Record<string, number | null>;
}

export function chooseCriterionLevel(samples: readonly CalibrationSample[]): CriterionLevel {
  const cases = ['A', 'B', 'C'];
  const reference = samples.filter(s => s.level === 1);
  const valid = (s: CalibrationSample) => s.errors.length === 0 && Number.isFinite(s.durationMs) && s.durationMs > 0
    && Object.keys(s.deviations).length === 19 && Object.values(s.deviations).every(n => n !== null && Number.isFinite(n) && n >= 0);
  if (reference.length !== cases.length || !cases.every(id => reference.some(s => s.caseId === id && valid(s)))) return 1;
  let best: CriterionLevel = 1;
  let time = reference.reduce((sum, s) => sum + s.durationMs, 0);
  for (const level of criterionLevels.slice(1)) {
    const group = samples.filter(s => s.level === level);
    if (group.length !== reference.length || !reference.every(b => {
      const s = group.find(row => row.caseId === b.caseId);
      return s && valid(s) && s.peak === level && Object.entries(b.deviations).every(([key, n]) =>
        s.deviations[key] != null && s.deviations[key]! <= n! + 0.00001);
    })) continue;
    const duration = group.reduce((sum, s) => sum + s.durationMs, 0);
    if (duration < time) { time = duration; best = level; }
  }
  return best;
}

export function resolveCriterionLevel(config: Configuration, criterionCount = 4): CriterionLevel {
  const mode = config.criterionConcurrency;
  if (mode !== 'auto') return mode === 2 || mode === 4 || mode === 8 ? mode : 1;
  return readMeasuredCriterionLevel(config, criterionCount) ?? 1;
}


/** Historical ×1 can also mean an incomplete or invalid calibration. */
export function readMeasuredCriterionLevel(config: Configuration, criterionCount = 4,
  read: (key: string) => string | null = key => localStorage.getItem(key)): CriterionLevel | undefined {
  try {
    const level = Number(read(concurrencyProfileKey(config, criterionCount)));
    if (level === 2 || level === 4 || level === 8) return level;
  } catch { /* Storage and invalid endpoints are handled like missing measurements. */ }
}
