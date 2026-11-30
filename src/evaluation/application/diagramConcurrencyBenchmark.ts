import type { ResponsesRoundMetrics } from '../../shared/domain/sharedResponsesContext.ts';
import { sharedParentPrefixMode, type MultimodalCampaignMode } from '../../shared/domain/multimodalPrefix.ts';
import { sumGradeScores } from '../../shared/domain/scorePrecision.ts';
import { gradeDiagramImages, getRubricSubcriteria, type GradingProvider, type GradingProposal, type SharedDiagramEvent } from '../../correction/api/index.ts';
import { criterionLevels, type CriterionWorkerLevel } from '../../shared/domain/criterionConcurrency.ts';
import type { AiModelConfiguration } from '../../shared/domain/aiModelProfiles.ts';
import type { ImageInput } from '../../shared/domain/imageInput.ts';
import { diagramTargetKey } from '../domain/scientificDiagramProtocol.ts';
import { SCIENTIFIC_DIAGRAM_FIXTURE_CONTEXT, SCIENTIFIC_DIAGRAM_FIXTURE_RUBRIC, type ScientificDiagramFixtureCase } from '../domain/scientificDiagramFixtures.ts';

export const diagnosticVariants = [
  { id: 'A', label: 'Conversation cumulative · ×1', level: 1, contextMode: undefined },
  { id: 'B', label: 'Contexte partagé · ×1', level: 1, contextMode: 'shared' },
  { id: 'C', label: 'Contexte partagé · ×4', level: 4, contextMode: 'shared' },
  { id: 'D', label: 'Image indépendante · ×1', level: 1, contextMode: 'independent' },
  { id: 'E', label: 'Image indépendante · ×4', level: 4, contextMode: 'independent' },
] as const;
export type DiagnosticVariant = typeof diagnosticVariants[number];

/** Rotate the order to limit systematic warm-cache/order bias. */
export function orderedDiagnosticVariants(repetition: number, caseIndex: number) {
  const offset = (repetition - 1 + caseIndex) % diagnosticVariants.length;
  return [...diagnosticVariants.slice(offset), ...diagnosticVariants.slice(0, offset)];
}

export const diagramBenchmarkLevels = [...criterionLevels, 12, 16] as const;
export type DiagramBenchmarkGroups = 4 | 8 | 16;

export function diagramBenchmarkPlan(limit: CriterionWorkerLevel, targeted: boolean) {
  const groups: DiagramBenchmarkGroups = limit >= 12 ? 16 : limit === 8 ? 8 : 4;
  return { groups, levels: targeted ? [limit] : diagramBenchmarkLevels.filter(level => level <= limit),
    warmup: !targeted, calibrate: !targeted && groups !== 16 };
}

export function concurrencyBenchmarkRubric(groups: DiagramBenchmarkGroups) {
  const original = SCIENTIFIC_DIAGRAM_FIXTURE_RUBRIC;
  if (groups === 4) return original;
  const partitions = original.criteria.map(criterion => {
    const targets = getRubricSubcriteria(criterion);
    const middle = Math.ceil(targets.length / 2);
    return [targets.slice(0, middle), targets.slice(middle)].filter(part => part.length > 0);
  });
  // Keep the original 8-group layout; split the largest remaining partitions
  // until 16 groups exist. Both 12 and 16 workers use this same rubric.
  let count = partitions.reduce((sum, parts) => sum + parts.length, 0);
  while (count < groups) {
    let bestCriterion = -1, bestPart = -1, size = 1;
    partitions.forEach((parts, c) => parts.forEach((part, p) => {
      if (part.length > size) { bestCriterion = c; bestPart = p; size = part.length; }
    }));
    if (bestCriterion < 0) throw new Error('Nombre de groupes supérieur aux décisions disponibles.');
    const parts = partitions[bestCriterion]!;
    const part = parts[bestPart]!;
    const middle = Math.ceil(part.length / 2);
    parts.splice(bestPart, 1, part.slice(0, middle), part.slice(middle));
    count++;
  }
  return { ...original, criteria: original.criteria.flatMap((criterion, c) =>
    partitions[c]!.map((subcriteria, i) => ({
      ...criterion, id: criterion.id + '/group-' + (i + 1), subcriteria,
      maxPoints: sumGradeScores(subcriteria.map(sub => sub.maxPoints)),
    }))) };
}

export async function measureDiagramConcurrency(fixture: ScientificDiagramFixtureCase, images: ImageInput[],
  level: CriterionWorkerLevel, createProvider: () => GradingProvider, signal: AbortSignal, progress: (completed: number) => void, groups: DiagramBenchmarkGroups = 4,
  diagnostic?: { variant: DiagnosticVariant; repetition: number }, subcriterionMode = false, campaignMode?: MultimodalCampaignMode, smartZoom = false, onSharedContext?: (event: SharedDiagramEvent) => void,
  zoomSettings?: Pick<AiModelConfiguration, 'smartZoomCopyBudget' | 'smartZoomRejections' | 'inspectionConcurrency'>) {
  const rubric = concurrencyBenchmarkRubric(subcriterionMode ? 4 : groups);
  const activeTasks = new Set<string>();
  const errors: string[] = [];
  const tokens: number[] = [];
  const calls: { promptTokens?: number; cachedPromptTokens?: number; promptEvaluationMs?: number; generatedTokens?: number; elapsedMs: number; doneReason?: string; imageCount?: number; promptId?: string; promptVersion?: number; contextTokens?: number; generationTokenLimit?: number; requestCount?: number }[] = [];
  const responsesRounds: ResponsesRoundMetrics[] = [];
  const sharedEvents: SharedDiagramEvent[] = [];
  const attempts: { criterionId: string; subcriterionId?: string; attempt: number; cause: string }[] = [];
  const shared = campaignMode === sharedParentPrefixMode;
  const concurrency = shared && level > 8 ? 8 : level;
  const multimodalPrefixMode = shared ? 'parallel' : campaignMode;
  let active = 0, peak = 0, completed = 0;
  let proposal: GradingProposal | undefined;
  const started = performance.now();
  try {
    proposal = await gradeDiagramImages(createProvider(), {
      ...zoomSettings,
      images, rubric, question: SCIENTIFIC_DIAGRAM_FIXTURE_CONTEXT, signal, multimodalPrefixMode, syntheticSharedContext: shared,
      onSharedContext: event => { sharedEvents.push(event); onSharedContext?.(event); },
      onResponsesRound: campaignMode ? round => responsesRounds.push(round) : undefined,
      execution: { level: concurrency, createProvider, contextMode: diagnostic?.variant.contextMode, granularity: subcriterionMode ? 'subcriterion' : 'criterion' },
      onActiveDiagramWorkers: smartZoom && subcriterionMode ? count => { peak = Math.max(peak, count); } : undefined,
      onCriterion: (_index, _title, result) => {
        if (subcriterionMode) return;
        if (result) { active--; progress(++completed); }
        else peak = Math.max(peak, ++active);
      },
      onSubcriterion: event => { if (subcriterionMode) { completed = event.completed; progress(completed); } },
      onCriterionAttempt: event => {
        if (!subcriterionMode) return;
        const key = JSON.stringify([event.criterionId, event.subcriterionId]);
        if (!smartZoom && event.status === 'started') { activeTasks.add(key); peak = Math.max(peak, activeTasks.size); }
        if (event.status === 'completed' || event.status === 'failed') activeTasks.delete(key);
        if (event.cause) attempts.push({ criterionId: event.criterionId, subcriterionId: event.subcriterionId,
          attempt: event.attempt, cause: event.cause });
        if (event.status === 'failed') errors.push(rubric.criteria[event.index]!.title + ' · ' + (event.subcriterionId ?? '') + ' · ' + (event.cause ?? 'Échec'));
      },
      onCriterionFailure: (index, cause) => {
        if (subcriterionMode) return;
        errors.push(rubric.criteria[index]!.title + ' · ' + String(cause));
        active--; progress(++completed);
      },
      onDiagnosticResult: trace => {
        if (trace.stage === 'analysis' && !trace.requestCount) {
          tokens.push(trace.generatedTokens ?? NaN);
          if (diagnostic || multimodalPrefixMode) calls.push({ promptTokens: trace.promptTokens, generatedTokens: trace.generatedTokens,
            cachedPromptTokens: trace.cachedPromptTokens, promptEvaluationMs: trace.promptEvaluationMs,
            elapsedMs: trace.elapsedMs, doneReason: trace.doneReason, imageCount: trace.requestMetadata?.imageCount,
            promptId: trace.promptId, promptVersion: trace.promptVersion, contextTokens: trace.contextTokens,
            generationTokenLimit: trace.generationTokenLimit });
        }
      },
    }, true, undefined, smartZoom);
  } catch (error) {
    signal.throwIfAborted();
    if (!errors.length) errors.push(String(error));
  }
  const durationMs = performance.now() - started;
  const deviations: Record<string, number | null> = { ...fixture.referencePoints };
  for (const key of Object.keys(deviations)) deviations[key] = null;
  const observedPoints = { ...deviations };
  for (const criterion of proposal?.criteria ?? []) {
    for (const sub of criterion.subcriteria ?? []) {
      const key = diagramTargetKey(criterion.criterionId.split('/group-')[0], sub.subcriterionId);
      if (key in deviations && (criterion.assessmentStatus !== 'not-evaluated' || criterion.independentSubcriteria) && sub.assessmentStatus !== 'not-evaluated') {
        deviations[key] = Math.abs(sub.points - fixture.referencePoints[key]!);
        observedPoints[key] = sub.points;
      }
    }
  }
  const measured = Object.values(deviations).filter((n): n is number => n !== null);
  const responses = responsesRounds.length ? summarizeResponsesRounds(responsesRounds) : undefined;
  const fallback = sharedEvents.find(event => event.phase === 'fallback');
  if (fallback) errors.push('Repli vers les requêtes indépendantes · ' + fallback.cause);
  const generated = responses ? responses.generatedTokens ?? null : tokens.length >= completed && tokens.length && tokens.every(Number.isFinite)
    ? tokens.reduce((a, b) => a + b, 0) : null;
  return { caseId: fixture.id,
    ...(campaignMode ? { prefixExperiment: { mode: campaignMode, calls, responsesRounds, responses, sharedEvents, attempts,
      successful: !errors.length && measured.length === 19, observedPoints, referencePoints: fixture.referencePoints } } : {}), groups: subcriterionMode ? 19 : groups, granularity: subcriterionMode ? 'subcriterion' as const : 'criterion' as const, level: concurrency, peak, durationMs, errors, deviations, measured: measured.length,
    exact: measured.filter(n => n < 0.001).length,
    diagnostic: diagnostic ? { variant: diagnostic.variant.id, contextMode: diagnostic.variant.contextMode ?? 'cumulative',
      repetition: diagnostic.repetition, observedPoints, referencePoints: fixture.referencePoints, calls } : undefined,
    tokensPerSecond: generated !== null && durationMs > 0 ? generated * 1000 / durationMs : null };
}
export type DiagramConcurrencySample = Awaited<ReturnType<typeof measureDiagramConcurrency>>;

export function summarizeResponsesRounds(rounds: readonly ResponsesRoundMetrics[]) {
  const sum = (key: 'promptTokens' | 'cachedPromptTokens' | 'generatedTokens' | 'promptEvaluationMs') => {
    const values = rounds.map(round => round[key]);
    return values.length && values.every((value): value is number => value !== undefined)
      ? values.reduce((total, value) => total + value, 0) : undefined;
  };
  const parents = rounds.filter(round => round.role === 'parent');
  return {
    requests: rounds.length,
    originalImages: rounds.reduce((total, round) => total + round.originalImages, 0),
    crops: rounds.reduce((total, round) => total + round.crops, 0),
    requestBodyBytes: rounds.reduce((total, round) => total + round.requestBodyBytes, 0),
    parentMs: parents.length ? parents.reduce((total, round) => total + round.elapsedMs, 0) : undefined,
    promptEvaluationMs: sum('promptEvaluationMs'),
    promptTokens: sum('promptTokens'), cachedPromptTokens: sum('cachedPromptTokens'), generatedTokens: sum('generatedTokens'),
  };
}
