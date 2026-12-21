import { GradingResponseFailure, gradingFailureLabels } from '../../shared/domain/gradingDiagnostics.ts';
import type { AiCallScheduling, AiWave, ScheduledAiCall } from '../../shared/domain/aiCallScheduling.ts';
import type { VisualLogprobProbe } from '../../shared/ports/visualLogprobProbe.ts';
import { createHybridDiagramShortcut } from '../../correction/api/index.ts';
import { configurationCompatibility, configuredMethod } from '../../shared/domain/aiConfigurationCompatibility.ts';
import type { AiModelConfiguration } from '../../shared/domain/aiModelProfiles.ts';
import type { VisualChoiceProbe } from '../../shared/ports/visualChoiceProbe.ts';
import { supportsSharedResponsesContext, type ResponsesRoundMetrics } from '../../shared/domain/sharedResponsesContext.ts';
import { sharedParentPrefixMode, type MultimodalCampaignMode } from '../../shared/domain/multimodalPrefix.ts';
import { sumGradeScores } from '../../shared/domain/scorePrecision.ts';
import { createDecisionDiagramShortcut, diagramSubcriterionPlan, gradeDiagramImages, type DiagramDecisionRun, type CriterionProposal, type GradingModelSettings, getRubricSubcriteria, type GradingProvider, type GradingProposal, type SharedDiagramEvent } from '../../correction/api/index.ts';
import { criterionLevels, type CriterionWorkerLevel } from '../../shared/domain/criterionConcurrency.ts';
import type { ImageInput } from '../../shared/domain/imageInput.ts';
import { diagramTargetKey } from '../domain/scientificDiagramProtocol.ts';
import { exportedZoomDiagnostics } from '../domain/diagramZoomDiagnostics.ts';
import { benchmarkError, campaignRound, inspectionBenefit, summarizeDecisionFamilies } from '../domain/sharedResponsesBenchmarkMetrics.ts';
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

interface HybridBenchmark {
  decision: GradingModelSettings;
  generation: GradingModelSettings;
  createDecisionProvider?: () => GradingProvider;
  probe: VisualChoiceProbe;
}

export function sharedHybridBenchmarkIssue(configuration: AiModelConfiguration): string | undefined {
  if (configuredMethod(configuration) !== 'hybrid-choice') return 'Sélectionnez un profil hybride décisionnel.';
  const compatibility = configurationCompatibility(configuration, { path: 'laboratory' }).sharedContext;
  return compatibility.status === 'experimental' ? undefined : compatibility.explanation;
}

function summarizeHybrid(run: DiagramDecisionRun, fallbacks: Set<string>, rounds: ResponsesRoundMetrics[], measured: number) {
  const decisions = Object.values(run.decisions);
  const accepted = decisions.filter(decision => decision.fast).length;
  const invalid = decisions.filter(decision => decision.letter === null && !decision.technicalFailure).length;
  const technical = decisions.filter(decision => decision.technicalFailure).length;
  const indeterminate = decisions.filter(decision => decision.letter === 'D').length;
  const requiresJustification = decisions.filter(decision => decision.letter === 'B' || decision.letter === 'C').length;
  return {
    eligible: run.eligible?.size ?? decisions.length,
    decisionCalls: rounds.filter(round => round.kind === 'decision').length,
    decisionContextErrors: rounds.filter(round => round.kind === 'decision' && round.error === 'Contexte Responses indisponible').length,
    accepted, invalid, indeterminate, fallbacks: fallbacks.size,
    fallbackReasons: { invalid, indeterminate, technical, requiresJustification,
      ineligible: fallbacks.size - invalid - technical - indeterminate - requiresJustification },
    repairCalls: rounds.filter(round => round.kind === 'repair').length,
    unassessed: 19 - measured,
    byCall: Object.fromEntries((['decision', 'generation', 'repair'] as const).map(kind => {
      const selected = rounds.filter(round => round.kind === kind);
      return [kind, { ...summarizeResponsesRounds(selected),
        cumulativeMs: selected.reduce((total, round) => total + round.elapsedMs, 0) }];
    })),
  };
}

export async function measureDiagramConcurrency(fixture: ScientificDiagramFixtureCase, images: ImageInput[],
  level: CriterionWorkerLevel, createProvider: () => GradingProvider, signal: AbortSignal, progress: (completed: number) => void, groups: DiagramBenchmarkGroups = 4,
  diagnostic?: { variant: DiagnosticVariant; repetition: number }, subcriterionMode = false, campaignMode?: MultimodalCampaignMode, smartZoom = false, onSharedContext?: (event: SharedDiagramEvent) => void,
  zoomSettings?: Pick<AiModelConfiguration, 'smartZoomCopyBudget' | 'smartZoomRejections' | 'inspectionConcurrency'>, hybrid?: HybridBenchmark,
  retainPartialOnCancel = false, scheduling?: {
    mode: AiCallScheduling; repetition: number; onWave?: (wave: AiWave) => void;
    logprobs?: { settings: GradingModelSettings; probe: VisualLogprobProbe };
  }) {
  const rubric = concurrencyBenchmarkRubric(subcriterionMode ? 4 : groups);
  const taskPlan = diagramSubcriterionPlan(rubric);
  const taskRubric = { ...rubric, criteria: taskPlan.map(task => task.criterion) };
  const activeTasks = new Set<string>();
  const errors: string[] = [];
  const tokens: number[] = [];
  const calls: { promptTokens?: number; cachedPromptTokens?: number; promptEvaluationMs?: number; generatedTokens?: number; elapsedMs: number; doneReason?: string; imageCount?: number; promptId?: string; promptVersion?: number; contextTokens?: number; generationTokenLimit?: number; requestCount?: number }[] = [];
  const responsesRounds: ResponsesRoundMetrics[] = [];
  const waves: AiWave[] = [];
  const scheduledCalls: ScheduledAiCall[] = [];
  const sharedEvents: (SharedDiagramEvent & { offsetMs: number })[] = [];
  const zoomByIndex = new Map<number, NonNullable<ReturnType<typeof exportedZoomDiagnostics>>[]>();
  const unresolved = new Set<string>();
  const assessedParents = new Map<number, CriterionProposal>();
  const attempts: { criterionId: string; subcriterionId?: string; attempt: number; cause: string }[] = [];
  const shared = campaignMode === sharedParentPrefixMode;
  const concurrency = shared && level > 8 ? 8 : level;
  const multimodalPrefixMode = shared ? 'parallel' : campaignMode;
  const decisionModel = hybrid?.decision.analysisModel?.trim();
  const generationModel = hybrid?.generation.analysisModel?.trim();
  const sameModel = decisionModel === generationModel && hybrid?.decision.apiKey === hybrid?.generation.apiKey &&
    hybrid?.decision.endpoint.trim().replace(/\/+$/, '') === hybrid?.generation.endpoint.trim().replace(/\/+$/, '');
  if (hybrid && ((!shared && !scheduling) || !subcriterionMode || level > 8 ||
    !decisionModel || !generationModel || hybrid.decision.correctionMethod !== 'generative' ||
    hybrid.generation.correctionMethod !== 'generative' ||
    !supportsSharedResponsesContext(hybrid.decision) || !supportsSharedResponsesContext(hybrid.generation) ||
    (!sameModel && !hybrid.createDecisionProvider))) {
    throw new Error('La campagne hybride exige des routes Responses locales, des modèles visuels, le contexte mère, et huit workers au maximum.');
  }
  const fallbacks = new Set<string>();
  const decisionRun: DiagramDecisionRun = { decisions: Object.create(null), eligible: new Set(), peakConcurrency: 0 };
  const shortcut = hybrid
    ? createDecisionDiagramShortcut(hybrid.decision, images, SCIENTIFIC_DIAGRAM_FIXTURE_CONTEXT, hybrid.probe, decisionRun)
    : scheduling?.logprobs && createHybridDiagramShortcut(scheduling.logprobs.settings, images,
      SCIENTIFIC_DIAGRAM_FIXTURE_CONTEXT, scheduling.logprobs.probe);
  let active = 0, peak = 0, completed = 0;
  let proposal: GradingProposal | undefined;
  const started = performance.now();
  try {
    proposal = await gradeDiagramImages(createProvider(), {
      ...zoomSettings,
      callScheduling: scheduling?.mode,
      onAiCall: scheduling ? call => scheduledCalls.push(call) : undefined,
      onAiWave: scheduling ? wave => {
        if (wave.finishedAt !== undefined) waves.push(wave);
        peak = Math.max(peak, wave.calls.length);
        scheduling.onWave?.(wave);
      } : undefined,
      images, rubric, question: SCIENTIFIC_DIAGRAM_FIXTURE_CONTEXT, signal, multimodalPrefixMode, syntheticSharedContext: shared,
      sharedDecisionProvider: shared && hybrid && !sameModel ? hybrid.createDecisionProvider!() : undefined,
      onGenerativeDiagramLeaf: shortcut ? id => { fallbacks.add(id); } : undefined,
      onSharedContext: event => {
        sharedEvents.push({ ...event, offsetMs: performance.now() - started,
          ...(event.cause ? { cause: benchmarkError(event.cause) } : {}) });
        onSharedContext?.(event);
      },
      onResponsesRound: campaignMode ? round => responsesRounds.push(round) : undefined,
      execution: { level: concurrency, createProvider, contextMode: diagnostic?.variant.contextMode, granularity: subcriterionMode ? 'subcriterion' : 'criterion' },
      onActiveDiagramWorkers: scheduling?.mode !== 'synchronized-waves' && smartZoom && subcriterionMode ? count => { peak = Math.max(peak, count); } : undefined,
      onCriterion: (_index, _title, result) => {
        if (subcriterionMode) return;
        if (result) { active--; progress(++completed); }
        else if (scheduling?.mode !== 'synchronized-waves') peak = Math.max(peak, ++active);
      },
      onSubcriterion: event => {
        if (retainPartialOnCancel && event.proposal) assessedParents.set(event.parentIndex, event.proposal);
        if (subcriterionMode) { completed = event.completed; progress(completed); }
      },
      onCriterionAttempt: event => {
        if (!subcriterionMode) return;
        const key = JSON.stringify([event.criterionId, event.subcriterionId]);
        if (scheduling?.mode !== 'synchronized-waves' && !smartZoom && event.status === 'started') { activeTasks.add(key); peak = Math.max(peak, activeTasks.size); }
        if (event.status === 'completed' || event.status === 'failed') activeTasks.delete(key);
        const summary = event.cause?.includes('[diagram-output:inspection]') ? benchmarkError(event.cause)
          : event.failure ? gradingFailureLabels[event.failure] : event.cause && (shared ? benchmarkError(event.cause) : event.cause);
        if (summary) attempts.push({ criterionId: event.criterionId, subcriterionId: event.subcriterionId,
          attempt: event.attempt, cause: summary });
        if (event.status === 'failed') errors.push(rubric.criteria[event.index]!.title + ' · ' + (event.subcriterionId ?? '') + ' · ' + (summary ?? 'Échec'));
      },
      onCriterionFailure: (index, cause) => {
        if (subcriterionMode) return;
        errors.push(rubric.criteria[index]!.title + ' · ' + (cause instanceof GradingResponseFailure
          ? gradingFailureLabels[cause.stage] : shared ? benchmarkError(String(cause)) : String(cause)));
        active--; progress(++completed);
      },
      onDiagnosticResult: trace => {
        if (shared && smartZoom && trace.targetIndex !== undefined && !trace.requestCount) {
          const zoomTrace = exportedZoomDiagnostics(trace.requestPayload, taskRubric);
          const index = trace.targetIndex;
          if (zoomTrace) zoomByIndex.set(index, [...(zoomByIndex.get(index) ?? []), zoomTrace]);
        }
        if (trace.stage === 'analysis' && !trace.requestCount) {
          tokens.push(trace.generatedTokens ?? NaN);
          if (diagnostic || multimodalPrefixMode) calls.push({ promptTokens: trace.promptTokens, generatedTokens: trace.generatedTokens,
            cachedPromptTokens: trace.cachedPromptTokens, promptEvaluationMs: trace.promptEvaluationMs,
            elapsedMs: trace.elapsedMs, doneReason: trace.doneReason, imageCount: trace.requestMetadata?.imageCount,
            promptId: trace.promptId, promptVersion: trace.promptVersion, contextTokens: trace.contextTokens,
            generationTokenLimit: trace.generationTokenLimit });
        }
      },
    }, true, undefined, smartZoom, shortcut);
  } catch (error) {
    if (!retainPartialOnCancel || !signal.aborted) {
      signal.throwIfAborted();
      if (!errors.length) errors.push(shared ? benchmarkError(String(error)) : String(error));
    }
  }
  const durationMs = performance.now() - started;
  const deviations: Record<string, number | null> = { ...fixture.referencePoints };
  for (const key of Object.keys(deviations)) deviations[key] = null;
  const observedPoints = { ...deviations };
  for (const criterion of proposal?.criteria ?? assessedParents.values()) {
    for (const sub of criterion.subcriteria ?? []) {
      const key = diagramTargetKey(criterion.criterionId.split('/group-')[0], sub.subcriterionId);
      if (key in deviations && (criterion.assessmentStatus !== 'not-evaluated' || criterion.independentSubcriteria) && sub.assessmentStatus !== 'not-evaluated') {
        deviations[key] = Math.abs(sub.points - fixture.referencePoints[key]!);
        observedPoints[key] = sub.points;
        if (sub.questionForTeacher || sub.diagramAssessment?.questionForTeacher) unresolved.add(key);
      }
    }
  }
  const measured = Object.values(deviations).filter((n): n is number => n !== null);
  const responses = responsesRounds.length ? summarizeResponsesRounds(responsesRounds) : undefined;
  const fallback = sharedEvents.find(event => event.phase === 'fallback');
  if (fallback) errors.push('Repli vers les requêtes indépendantes · ' + fallback.cause);
  const hybridStats = hybrid && summarizeHybrid(decisionRun, fallbacks, responsesRounds, measured.length);
  if (hybridStats && !hybridStats.decisionCalls) errors.push('Le moteur hybride n’a réalisé aucun appel décisionnel.');
  const leaves = shared && taskPlan.map((task, index) => {
    const criterionId = rubric.criteria[task.parentIndex]!.id;
    const subcriterionId = task.subcriterionId ?? task.criterion.subcriteria?.[0]?.id;
    const key = diagramTargetKey(criterionId, subcriterionId ?? '');
    const points = observedPoints[key] ?? null;
    const reference = fixture.referencePoints[key] ?? null;
    const decision = decisionRun.decisions[key];
    const traces = zoomByIndex.get(index + 1) ?? [];
    const rounds = responsesRounds.filter(round => round.targetIndex === index + 1);
    const comparisons = traces.flatMap(trace => trace.comparisons ?? []);
    const comparison = comparisons.at(-1);
    const inspections = traces.flatMap(trace => trace.events);
    const waiting = traces.flatMap(trace => trace.inspectionWaitMs ?? []);
    const transmitted = rounds.reduce((sum, round) => sum + round.crops, 0);
    const requested = waiting.length > 0;
    return {
      targetIndex: index + 1, criterionId, subcriterionId, points, reference,
      ...(hybrid ? { decision: {
        eligible: decisionRun.eligible?.has(key) ?? false,
        letter: decision?.letter ?? null, accepted: decision?.fast ?? false,
        technicalFailure: decision?.technicalFailure ?? false, durationMs: decision?.durationMs ?? null,
        fallback: fallbacks.has(task.criterion.id),
        fallbackReason: !fallbacks.has(task.criterion.id) ? null : decision?.technicalFailure ? 'technical'
          : decision?.letter === 'D' ? 'indeterminate' : decision?.letter ? 'requiresJustification' : decision ? 'invalid' : 'ineligible',
        correct: decision?.fast && reference !== null && points !== null ? Math.abs(points - reference) < .001 : null,
      } } : {}),
      zoom: {
        enabled: smartZoom && !decision?.fast, requested,
        invalid: attempts.some(attempt => attempt.criterionId === criterionId && attempt.subcriterionId === subcriterionId &&
          attempt.cause === 'Demande d’inspection invalide ou non résolue'),
        offered: traces.some(trace => trace.offered),
        toolCalls: inspections.length, inspections, transmitted,
        readableCrops: traces.reduce((sum, trace) => sum + (trace.cropsInReadableResponses ?? 0), 0),
        waitMs: requested ? waiting.reduce((sum, ms) => sum + ms, 0) : null,
        comparison: comparison ?? null,
        benefit: requested && reference !== null
          ? inspectionBenefit(comparison?.before.points ?? null, transmitted ? points : null, reference, unresolved.has(key) || points === null)
          : null,
      },
    };
  });
  const contextForRole = (role: 'decision' | 'generation') => {
    const events = sharedEvents.filter(event => event.models === role || event.models === 'both');
    if (events.some(event => event.phase === 'fallback')) return 'independent-fallback';
    const used = responsesRounds.some(round => role === 'decision' ? round.kind === 'decision' : round.kind === 'generation' || round.kind === 'repair');
    return used ? 'shared-parent' : 'unused';
  };
  const execution = shared && {
    requestedMethod: hybrid ? 'hybrid-choice' : 'generative',
    effectiveMethod: hybrid ? hybridStats?.decisionCalls ? 'hybrid-choice' : null : proposal ? 'generative' : null,
    ...(hybrid ? { decisionModel, generationModel, decisionContext: contextForRole('decision') } : {}),
    generationContext: contextForRole('generation'), requestedConcurrency: level, peakWorkers: peak,
    zoomEnabled: smartZoom, inspectionConcurrency: smartZoom ? Math.min(concurrency, zoomSettings?.inspectionConcurrency ?? 2) : 0,
    contextCreations: sharedEvents.filter(event => event.phase === 'creating').length,
    contextRebuilds: sharedEvents.filter(event => event.phase === 'rebuilding').length,
  };
  const generated = responses ? responses.generatedTokens ?? null : tokens.length >= completed && tokens.length && tokens.every(Number.isFinite)
    ? tokens.reduce((a, b) => a + b, 0) : null;
  const callTotal = (key: 'inputTokens' | 'cachedTokens' | 'outputTokens' | 'prefillMs') =>
    scheduledCalls.length && scheduledCalls.every(call => call[key] !== undefined)
      ? scheduledCalls.reduce((sum, call) => sum + call[key]!, 0) : null;
  const cacheInput = callTotal('inputTokens');
  const cacheHits = callTotal('cachedTokens');
  const summedOutput = callTotal('outputTokens');
  const validDeltas = Object.entries(observedPoints).flatMap(([key, points]) =>
    points === null ? [] : [points - fixture.referencePoints[key]!]);
  const criterionQuality = scheduling ? concurrencyBenchmarkRubric(4).criteria.map(criterion => {
    const targets = getRubricSubcriteria(criterion).map(sub => diagramTargetKey(criterion.id, sub.id));
    const knownDeviations = targets.flatMap(key => deviations[key] ?? []);
    const complete = knownDeviations.length === targets.length;
    return {
      criterionId: criterion.id, measured: knownDeviations.length, total: targets.length,
      exact: knownDeviations.filter(deviation => deviation < .001).length,
      exactCriterion: complete ? knownDeviations.every(deviation => deviation < .001) : null,
      absoluteDeviation: complete ? sumGradeScores(knownDeviations) : null,
    };
  }) : undefined;
  return { caseId: fixture.id,
    ...(scheduling ? { scheduling: {
      mode: scheduling.mode, repetition: scheduling.repetition, waves, calls: scheduledCalls, fallbacks: fallbacks.size,
      metrics: {
        imageCount: scheduledCalls.reduce((sum, call) => sum + (call.images ?? 0), 0),
        cacheRate: cacheInput && cacheHits !== null ? cacheHits / cacheInput : null,
        prefillMs: callTotal('prefillMs'),
        tokensPerSecond: summedOutput !== null && durationMs > 0 ? summedOutput * 1000 / durationMs : null,
        barrierMs: waves.length ? waves.reduce((sum, wave) => sum + (wave.barrierWaitMs ?? 0), 0) : null,
        slotsUsed: waves.length ? waves.reduce((sum, wave) => sum + wave.effective, 0) /
          waves.reduce((sum, wave) => sum + wave.capacity, 0) : null,
        queueMs: scheduledCalls.reduce((sum, call) => sum + (call.startedAt ?? call.enqueuedAt) - call.enqueuedAt, 0),
        interruptionCount: scheduledCalls.some(call => call.interruptionMs !== undefined)
          ? scheduledCalls.reduce((sum, call) => sum + (call.interruptionMs?.length ?? 0), 0) : null,
        repairs: scheduledCalls.filter(call => call.kind === 'repair').length,
        retries: scheduledCalls.filter(call => call.kind === 'retry').length,
        zooms: scheduledCalls.filter(call => call.kind === 'zoom' && call.images).length,
        overScore: sumGradeScores(validDeltas.filter(value => value > 0)),
        underScore: Math.abs(sumGradeScores(validDeltas.filter(value => value < 0))),
      },
      absoluteDeviation: measured.length === 19 ? sumGradeScores(measured) : null,
      finalScoreDeviation: measured.length === 19 ? Math.abs(sumGradeScores(validDeltas)) : null,
      criterionQuality,
      observedPoints, referencePoints: fixture.referencePoints,
      cancelled: signal.aborted, incomplete: measured.length !== 19 || Boolean(proposal?.scoreIncomplete),
    } } : {}),
    ...(campaignMode ? { prefixExperiment: { mode: campaignMode, calls, responsesRounds: responsesRounds.map(round => campaignRound(round, started)), responses, sharedEvents, attempts,
      ...(execution ? { execution } : {}), ...(leaves ? { leaves } : {}), ...(hybridStats ? { hybrid: { ...hybridStats, ...(leaves ? { byFamily: summarizeDecisionFamilies(leaves) } : {}) } } : {}),
      ...(signal.aborted ? { cancelled: true } : {}),
      totalAbsoluteDeviation: measured.length === 19 ? sumGradeScores(measured) : null,
      finalScoreDeviation: measured.length === 19 ? Math.abs(sumGradeScores(Object.values(observedPoints) as number[]) -
        sumGradeScores(Object.values(fixture.referencePoints))) : null,
      successful: !signal.aborted && !errors.length && measured.length === 19, observedPoints, referencePoints: fixture.referencePoints } } : {}), groups: subcriterionMode ? 19 : groups, granularity: subcriterionMode ? 'subcriterion' as const : 'criterion' as const, level: concurrency, peak, durationMs, errors, deviations, measured: measured.length,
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
  const promptTokens = sum('promptTokens');
  const cachedPromptTokens = sum('cachedPromptTokens');
  const cacheComparable = promptTokens !== undefined && cachedPromptTokens !== undefined && cachedPromptTokens <= promptTokens;
  return {
    requests: rounds.length,
    originalImages: rounds.reduce((total, round) => total + round.originalImages, 0),
    crops: rounds.reduce((total, round) => total + round.crops, 0),
    requestBodyBytes: rounds.reduce((total, round) => total + round.requestBodyBytes, 0),
    parentMs: parents.length ? parents.reduce((total, round) => total + round.elapsedMs, 0) : undefined,
    promptEvaluationMs: sum('promptEvaluationMs'),
    promptTokens, cachedPromptTokens, generatedTokens: sum('generatedTokens'),
    uncachedPromptTokens: cacheComparable ? promptTokens - cachedPromptTokens : undefined,
    cacheRatio: cacheComparable && promptTokens > 0 ? cachedPromptTokens / promptTokens : undefined,
    cumulativeMs: rounds.reduce((sum, round) => sum + round.elapsedMs, 0),
    branches: rounds.filter(round => round.role === 'child').length,
    continuations: rounds.filter(round => round.role === 'continuation').length,
  };
}
