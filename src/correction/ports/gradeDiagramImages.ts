import { createAiWaveScheduler, observeAiCalls, type ScheduledAiCall, type AiCallScheduling, type AiCallScope, type AiCallTiming, type AiWave, type ScheduleAiCall } from '../../shared/domain/aiCallScheduling.ts';
import type { VisualChoiceContext } from '../../shared/ports/visualChoiceProbe.ts';
import { SharedResponsesContextLost, type ResponsesRoundMetrics } from '../../shared/domain/sharedResponsesContext.ts';
import { sharedDiagramParent, type SharedDiagramEvent } from './sharedDiagramParent.ts';
import { gradingTarget, publishGradingDiagnostic, type GradingResult, type GradingTarget } from '../../shared/ports/gradingDiagnostics.ts';
import type { MultimodalPrefixMode } from '../../shared/domain/multimodalPrefix.ts';
import { arrowContext } from '../../shared/adapters/image/arrowContext.ts';
import { prepareVisionPages } from '../../shared/adapters/image/resizeVisionImage.ts';
import { runInspectionWorkers } from '../../shared/domain/inspectionWorkers.ts';
import { assembleDiagramParent, assembleDiagramProposal, diagramSubcriterionPlan } from '../domain/diagramSubcriterionPlan.ts';
import type { CriterionProposal } from '../domain/grading.ts';
import { runCriterionWorkers, type CriterionWorkerLevel } from '../../shared/domain/criterionConcurrency.ts';
import type { DiagnosticModelResult, GradingProvider, ImageInput } from './aiProvider.ts';
import { parseGradingProposal, type GradingProposal } from '../domain/grading.ts';
import { sumGradeScores } from '../../shared/domain/scorePrecision.ts';
import { getRubricSubcriteria, type Rubric, type RubricCriterion } from '../domain/rubric.ts';
import { checkDiagramModelWithBackoff, diagramRetryDelayMs, isDiagramModelUnavailable, isRetryableDiagramFailure,
  MAX_DIAGRAM_CRITERION_ATTEMPTS, waitForDiagramRetry } from '../domain/diagramRetryPolicy.ts';

export interface DiagramImageGradingInput {
  diagnosticCorrectionId?: string;
  callScheduling?: AiCallScheduling;
  onAiWave?: (wave: AiWave) => void;
  callScopes?: AiCallScope[];
  onAiCall?: (call: ScheduledAiCall) => void;
  assignmentId?: string;
  copyId?: string;
  diagnosticTargetKind?: GradingTarget['kind'];
  diagnosticPositions?: { indices: number[]; total: number };
  inspectionCheckpoint?: import('../../shared/domain/adaptiveDiagramZoom.ts').InspectionCheckpoint;
  inspectionKey?: (index: number) => string;
  historicalZoom?: boolean;
  reviewDiagramFacts?: boolean;
  onActiveDiagramWorkers?: (count: number) => void;
  inspectionConcurrency?: 1 | 2 | 4 | 8;
  smartZoomCopyBudget?: number;
  smartZoomRejections?: number;
  multimodalPrefixMode?: MultimodalPrefixMode;
  /** Set by the bundled synthetic diagram benchmark only. */
  syntheticSharedContext?: boolean;
  localSharedDiagramContext?: boolean;
  sharedDecisionProvider?: GradingProvider;
  onGenerativeDiagramLeaf?: (criterionId: string) => void;
  onSharedContext?: (event: SharedDiagramEvent) => void;
  onResponsesRound?: (round: ResponsesRoundMetrics) => void;
  execution?: { level: CriterionWorkerLevel; createProvider: () => GradingProvider;
    /** Explicit context protocol. Omitted preserves the existing correction protocol. */
    contextMode?: 'shared' | 'independent'; granularity?: 'criterion' | 'subcriterion' };
  images: ImageInput[];
  rubric: Rubric;
  question: string;
  signal?: AbortSignal;
  onCriterion?: (index: number, title: string, proposal?: GradingProposal) => void | Promise<void>;
  /** A snapshot after each leaf, in original parent coordinates. */
  previousCriteria?: readonly CriterionProposal[];
  onSubcriterion?: (event: { completed: number; total: number; parentIndex: number; title: string; proposal?: CriterionProposal }) => void | Promise<void>;
  onCriterionFailure?: (index: number, cause: unknown) => void | Promise<void>;
  onDiagnosticResult?: (result: DiagnosticModelResult) => void;
  onCriterionAttempt?: (event: { index: number; criterionId: string; subcriterionId?: string; attempt: number; status: 'started' | 'retrying' | 'completed' | 'failed'; durationMs?: number; cause?: string }) => void | Promise<void>;
}

/** An experimental shortcut may supply a provisional teacher-review proposal for one criterion.
 * Null deliberately delegates to the unchanged generative engine. */
export type DiagramCriterionShortcut = (criterion: RubricCriterion, signal?: AbortSignal, onActivity?: () => void, sourceCriterionId?: string, preparePages?: () => Promise<ImageInput[]>, shared?: VisualChoiceContext, schedule?: ScheduleAiCall) => Promise<GradingProposal | null>;

export async function gradeDiagramImages(provider: GradingProvider,
  request: DiagramImageGradingInput,
  split: boolean, onActivity?: () => void, allowSmartZoom = false, shortcut?: DiagramCriterionShortcut): Promise<GradingProposal> {
  const { rubric, signal } = request;
  const correctionId = request.diagnosticCorrectionId ?? crypto.randomUUID();
  split = split || Boolean(shortcut);
  if (split && request.execution?.granularity === 'subcriterion') {
    return gradeDiagramSubcriteria(provider, { ...request, diagnosticCorrectionId: correctionId }, onActivity, allowSmartZoom, shortcut);
  }
  const groups = split ? rubric.criteria.map(criterion => [criterion]) : [rubric.criteria];
  const diagramConversation = {};
  const checkpoint: NonNullable<DiagramImageGradingInput['inspectionCheckpoint']> = request.inspectionCheckpoint ??
    { copy: { used: 0, limit: request.smartZoomCopyBudget ?? 12 }, leaves: {} };
  const proposals: GradingProposal[] = [];
  let lastFailure: unknown;
  const mode = request.multimodalPrefixMode;
  const useSharedParent = request.syntheticSharedContext || request.localSharedDiagramContext;
  if (useSharedParent && (!provider.prepareSharedDiagramParent || !split || (request.execution?.level ?? 1) > 8 ||
    request.diagnosticTargetKind !== 'subcriterion' || !request.execution)) {
    throw new Error('Le contexte mère exige un découpage par sous-critère sur Responses local, avec huit appels au maximum.');
  }
  const level = split && mode !== 'sequential' ? request.execution?.level ?? 1 : 1;
  const waves = request.callScheduling === 'synchronized-waves'
    ? createAiWaveScheduler(level, request.execution?.level ?? 1, signal, wave => {
        publishGradingDiagnostic({ type: 'wave', correctionId, assignmentId: request.assignmentId, copyId: request.copyId, wave });
        if (wave.finishedAt !== undefined) wave.calls.forEach(call => request.onAiCall?.(call));
        request.onActiveDiagramWorkers?.(wave.finishedAt === undefined
          ? wave.calls.filter(call => call.scope).length : 0);
        request.onAiWave?.(wave);
      }, request.inspectionConcurrency ?? 2) : undefined;
  const control: ScheduleAiCall = waves?.control ??
    (request.onAiCall ? observeAiCalls(signal, request.onAiCall) : (_metadata, run) => run({}));
  const controlRound = (timing: AiCallTiming) => waves || request.onAiCall ? (round: ResponsesRoundMetrics) => {
    Object.assign(timing, {
      httpStatus: round.status, ttftMs: round.ttftMs, prefillMs: round.promptEvaluationMs,
      inputTokens: round.promptTokens, cachedTokens: round.cachedPromptTokens, outputTokens: round.generatedTokens,
    });
    request.onResponsesRound?.(round);
  } : request.onResponsesRound;
  let preparedPages: Promise<ImageInput[]> | undefined;
  const prepareDiagramPages = mode || useSharedParent ? () => preparedPages ??= prepareVisionPages(request.images, signal) : undefined;
  let hints: Promise<string> | undefined;
  const diagramImageHints = prepareDiagramPages
    ? () => hints ??= prepareDiagramPages().then(pages => arrowContext(pages, undefined, signal))
    : undefined;
  const contextMode = split ? mode || useSharedParent ? 'independent' : request.execution?.contextMode : undefined;
  const isolated = level > 1 || contextMode !== undefined;
  // The legacy explicit-context protocol stays separate from the local Responses parent.
  const shared = contextMode === 'shared';
  const rootId = shared && groups.length > 1 ? await provider.prepareDiagramContext?.(request.images, signal) : undefined;
  if (contextMode === 'shared' && !rootId) throw new Error('Le serveur ne fournit pas de contexte partagé pour cette variante.');
  const openParent = (parentProvider: GradingProvider, models: SharedDiagramEvent['models'], lazy: boolean) => {
    const prepareParent = parentProvider.prepareSharedDiagramParent?.bind(parentProvider);
    if (!prepareParent) throw new Error('Le modèle ne fournit pas de contexte mère Responses.');
    return sharedDiagramParent(async () => {
      const images = await prepareDiagramPages!();
      const hints = await diagramImageHints!();
      return control({ kind: 'parent', images: images.length }, timing => prepareParent({
        images, question: request.question, hints,
      }, signal, controlRound(timing)));
    }, signal, event => request.onSharedContext?.({ ...event, models }), lazy);
  };
  const separateDecision = shortcut && request.sharedDecisionProvider;
  const sharedParent = useSharedParent
    ? openParent(provider, shortcut && !separateDecision ? 'both' : 'generation', Boolean(separateDecision)) : undefined;
  const decisionParent = sharedParent && separateDecision ? openParent(separateDecision, 'decision', false) : sharedParent;
  const initialParent = decisionParent?.current();
  if (!waves) await initialParent;
  else void initialParent?.catch(() => {});
  const probe = !sharedParent && level > 1 && groups.length > 1 && !shared && provider.probeDiagramModel
    ? () => control({ kind: 'readiness' }, timing => provider.probeDiagramModel!(signal, controlRound(timing))) : undefined;
  let readiness = probe ? checkDiagramModelWithBackoff(probe, signal) : undefined;
  if (!waves) await readiness;
  else void readiness?.catch(() => {});
  const grade = async (index: number, enterInspection?: () => Promise<void>, schedule?: ScheduleAiCall) => {
    const criteria = groups[index]!;
    signal?.throwIfAborted();
    const part = { ...rubric, criteria };
    const title = criteria[0]?.title ?? rubric.title;
    if (split) await request.onCriterion?.(index, title);
    signal?.throwIfAborted();
    let proposal: GradingProposal | undefined;
    const adaptive = enterInspection ? {
      enterInspection, copy: checkpoint.copy,
      id: criteria[0]?.subcriteria?.length === 1 ? criteria[0].subcriteria[0]!.id : criteria[0]!.id,
      rejectionLimit: request.smartZoomRejections,
      leaf: checkpoint.leaves[request.inspectionKey?.(index) ?? JSON.stringify([criteria[0]!.id, null])] ??= { used: 0, rejected: 0, inspected: [] },
    } : undefined;
    const target = gradingTarget(correctionId, request.diagnosticTargetKind ?? (split ? 'criterion' : 'copy'),
      split ? (request.diagnosticPositions?.indices[index] ?? index + 1) : undefined,
      split ? (request.diagnosticPositions?.total ?? groups.length) : undefined);
    const reportRound = (attempt: number) => request.onResponsesRound && ((round: ResponsesRoundMetrics) =>
      request.onResponsesRound?.({ ...round, targetIndex: target.index, attempt }));
    let lastCause: unknown;
    let attempts = 0;
    let result: GradingResult = 'failed';
    try {
      let decisionResolved = false;
      for (let attempt = 1; attempt <= MAX_DIAGRAM_CRITERION_ATTEMPTS; attempt += 1) {
        const started = Date.now();
        await request.onCriterionAttempt?.({ index, criterionId: criteria[0]?.id ?? '', attempt, status: attempt === 1 ? 'started' : 'retrying' });
        let readyForAttempt: Promise<void> | undefined;
        let dispatched = false;
        let parentOwner: typeof sharedParent;
        let parentAttempt: ReturnType<NonNullable<typeof sharedParent>['current']> | undefined;
        try {
          do {
            if (initialParent) await initialParent;
            readyForAttempt = readiness;
            if (readyForAttempt) await readyForAttempt;
          } while (readyForAttempt !== readiness);
          signal?.throwIfAborted();
          dispatched = true;
          attempts = attempt;
          let fast: GradingProposal | null = null;
          if (!decisionResolved && (attempt === 1 || decisionParent) && shortcut &&
            !getRubricSubcriteria(criteria[0]!).some(sub => sub.diagramFacts?.length)) {
            parentOwner = decisionParent;
            parentAttempt = parentOwner?.current();
            fast = await shortcut(criteria[0]!, signal, onActivity, undefined, prepareDiagramPages, parentAttempt || request.onResponsesRound
              ? { parent: await parentAttempt, onRound: reportRound(attempt) } : undefined, schedule);
          }
          decisionResolved = true;
          signal?.throwIfAborted();
          if (fast) {
            proposal = fast;
          } else {
            if (shortcut) request.onGenerativeDiagramLeaf?.(criteria[0]!.id);
            parentOwner = sharedParent;
            parentAttempt = parentOwner?.current();
            const parent = parentAttempt ? await parentAttempt : undefined;
            // Each attempt starts an independent branch from the current parent.
            const isolatedProvider = isolated ? request.execution?.createProvider() ?? provider : provider;
            const raw = await isolatedProvider.generate({
              question: request.question.trim() || 'Évalue uniquement les caractéristiques observables du dessin selon le barème fourni.',
              rubric: JSON.stringify(part),
              images: request.images,
              directGenerativeVision: true,
              prepareDiagramPages, diagramImageHints,
              sharedDiagramParent: parent, syntheticDiagramExperiment: request.syntheticSharedContext, localSharedDiagramContext: request.localSharedDiagramContext, onResponsesRound: reportRound(attempt),
              gradingTarget: target,
              scheduleAiCall: schedule,
              aiCallKind: attempt > 1 ? 'retry' : shortcut ? 'fallback' : 'generation',
              retryDiagramGenerationLimit: true,
              reviewDiagramFacts: request.reviewDiagramFacts,
              ...(split || allowSmartZoom ? { diagramConversation: adaptive ? { adaptive } : attempt > 1 ? {} : isolated ? (rootId ? { responseId: rootId } : {}) : diagramConversation } : {}),
              ...(split ? { diagramCriterionLabel: (index + 1) + '/' + groups.length + ' · ' + title } : {}),
              diagramCriterionAttempt: attempt,
            }, onActivity, undefined, undefined, request.onDiagnosticResult && (trace =>
              request.onDiagnosticResult?.({ ...trace, targetIndex: target.index })), undefined, undefined, undefined, signal);
            signal?.throwIfAborted();
            proposal = parseGradingProposal(raw, part);
          }
          result = proposal.scoreIncomplete ? 'review' : 'validated';
          const durationMs = Date.now() - started;
          await request.onCriterionAttempt?.({ index, criterionId: criteria[0]?.id ?? '', attempt, status: 'completed', durationMs });
          break;
        } catch (cause) {
          signal?.throwIfAborted();
          lastCause = cause;
          const durationMs = Date.now() - started;
          const recovering = dispatched && probe && isDiagramModelUnavailable(cause);
          if (recovering && readyForAttempt === readiness) {
            readiness = checkDiagramModelWithBackoff(probe, signal, true);
            // A failure on the last attempt can start recovery before any worker awaits it.
            void readiness.catch(() => {});
          }
          const lostParent = cause instanceof SharedResponsesContextLost && Boolean(parentOwner && parentAttempt);
          if (cause instanceof SharedResponsesContextLost && parentOwner && parentAttempt) {
            parentOwner.recover(parentAttempt, cause);
            // Keep this worker's slot until its recovery request has drained.
            if (attempt === MAX_DIAGRAM_CRITERION_ATTEMPTS) await parentOwner.current();
          }
          const retry = dispatched && attempt < MAX_DIAGRAM_CRITERION_ATTEMPTS && (lostParent || isRetryableDiagramFailure(cause));
          await request.onCriterionAttempt?.({ index, criterionId: criteria[0]?.id ?? '', attempt, status: retry ? 'retrying' : 'failed', durationMs, cause: cause instanceof Error ? cause.message : String(cause) });
          if (!retry) break;
          if (!recovering && !lostParent) await waitForDiagramRetry(diagramRetryDelayMs(attempt + 1), signal);
        }
      }
    } finally {
      publishGradingDiagnostic({ type: 'result', target, result: signal?.aborted ? 'cancelled' : result, attempts });
    }
    if (!proposal) {
      if (!split || !request.onCriterionFailure) throw lastCause;
      lastFailure = lastCause;
      await request.onCriterionFailure(index, lastCause);
      return;
    }
    proposals[index] = proposal;
    if (split) await request.onCriterion?.(index, title, proposal);
  };
  const scopes = request.callScopes ?? groups.map((criteria, index) => ({
    criterionId: criteria[0]?.id ?? rubric.title, criterionPosition: index,
  }));
  let active = 0;
  const adjust = (change: number) => request.onActiveDiagramWorkers?.(active += change);
  const visit = async (index: number, enterInspection?: () => Promise<void>) => {
    adjust(1);
    try {
      await grade(index, enterInspection && (async () => {
        adjust(-1);
        try { await enterInspection(); }
        finally { adjust(1); }
      }), request.onAiCall ? observeAiCalls(signal, request.onAiCall, scopes[index]) : undefined);
    } finally { adjust(-1); }
  };
  const runWorkers = (start: number, count: number, concurrency: CriterionWorkerLevel) =>
    waves ? waves.run(scopes.slice(start, start + count), (index, schedule) =>
      grade(start + index, allowSmartZoom && isolated && !shared && split && !request.historicalZoom
        ? async () => {} : undefined, schedule), concurrency)
    : allowSmartZoom && isolated && !shared && split && !request.historicalZoom
      ? runInspectionWorkers(count, concurrency, request.inspectionConcurrency ?? 2, signal,
        (index, inspect) => visit(start + index, inspect))
      : runCriterionWorkers(count, concurrency, signal, index => visit(start + index));
  try {
    if (mode === 'first-useful' && level > 1 && groups.length > 1) {
      await runWorkers(0, 1, 1);
      await runWorkers(1, groups.length - 1, level);
    } else {
      await runWorkers(0, groups.length, level);
    }
  } finally {
    // Drain the shared probe even if the final running task used its last attempt.
    await readiness?.catch(() => {});
    await decisionParent?.pending()?.catch(() => {});
    await sharedParent?.pending()?.catch(() => {});
  }
  signal?.throwIfAborted();
  if (!split) return proposals[0]!;
  if (!proposals.length && split && groups.length) throw lastFailure;
  const assessedIds = new Set(proposals.flatMap(proposal => proposal.criteria.map(criterion => criterion.criterionId)));
  const assessedRubric = { ...rubric, criteria: rubric.criteria.filter(criterion => assessedIds.has(criterion.id)) };
  const partial = assessedRubric.criteria.length !== rubric.criteria.length;
  const result = {
    summary: 'Proposition visuelle à vérifier.',
    criteria: proposals.flatMap(proposal => proposal.criteria),
    questionsForTeacher: proposals.flatMap(proposal => proposal.questionsForTeacher),
  };
  const proposal = parseGradingProposal(JSON.stringify(result), assessedRubric);
  const resultWithScope = partial ? { ...proposal, scoreIncomplete: true } : proposal;
  return shortcut && resultWithScope.scoreIncomplete ? {
    ...resultWithScope,
    finalScore: sumGradeScores(resultWithScope.criteria.flatMap(criterion => criterion.assessmentStatus !== 'not-evaluated'
      ? [criterion.points] : criterion.independentSubcriteria
        ? (criterion.subcriteria ?? []).filter(sub => sub.assessmentStatus !== 'not-evaluated').map(sub => sub.points) : [])),
  } : resultWithScope;
}

/** Direct batch grading: every group starts with all original images and no shared response ID. */
export function gradeDiagramImagesBatch(createProvider: () => GradingProvider, request: DiagramImageGradingInput, allowSmartZoom = false) {
  return gradeDiagramImages(createProvider(), { ...request, execution: { level: 4, contextMode: 'independent', createProvider } }, true, undefined, allowSmartZoom);
}

/** Reuse the existing retry, parsing and bounded worker engine. Internal task IDs
 * never escape to teacher-facing criterion callbacks or the final proposal. */
async function gradeDiagramSubcriteria(provider: GradingProvider, request: DiagramImageGradingInput,
  onActivity: (() => void) | undefined, allowSmartZoom: boolean, shortcut?: DiagramCriterionShortcut): Promise<GradingProposal> {
  const tasks = diagramSubcriterionPlan(request.rubric);
  const results = new Map<string, CriterionProposal>();
  const questions: string[] = [];
  // A resumed parent may contain valid leaves and explicit unresolved placeholders.
  // Only reuse validated individual results for this same rubric snapshot.
  const remaining = tasks.filter(task => {
    const parent = request.rubric.criteria[task.parentIndex]!;
    const previous = request.previousCriteria?.find(item => item.criterionId === parent.id);
    if (!task.subcriterionId) {
      if (!previous || previous.assessmentStatus === 'not-evaluated' || !Number.isFinite(previous.points) ||
        previous.points < Math.min(0, parent.maxPoints) || previous.points > Math.max(0, parent.maxPoints)) return true;
      results.set(task.criterion.id, { ...previous, criterionId: task.criterion.id });
      return false;
    }
    const sub = previous?.subcriteria?.find(item => item.subcriterionId === task.subcriterionId);
    if (!previous?.independentSubcriteria || !sub || sub.assessmentStatus === 'not-evaluated' || sub.maxPoints !== task.criterion.maxPoints ||
      !Number.isFinite(sub.points) || sub.points < 0 || sub.points > sub.maxPoints || !sub.evidence.trim()) return true;
    results.set(task.criterion.id, { criterionId: task.criterion.id, points: sub.points,
      rationale: sub.diagramAssessment?.rationale ?? '', evidence: sub.evidence,
      confidence: sub.diagramAssessment ? sub.diagramAssessment.confidence : previous.confidence,
      ...sub.diagramAssessment, subcriteria: [sub],
      ...(sub.questionForTeacher ? { questionForTeacher: sub.questionForTeacher } : {}) });
    return false;
  });
  let completed = tasks.length - remaining.length;
  if (!remaining.length) return assembleDiagramProposal(request.rubric, tasks, results, questions);
  const pending = request.rubric.criteria.map((_item, index) => remaining.filter(task => task.parentIndex === index).length);
  const started = new Set<number>();
  const failures = new Map<number, unknown>();
  let lastFailure: unknown;
  const finish = async (index: number, proposal?: GradingProposal, cause?: unknown) => {
    const task = remaining[index]!;
    if (proposal) {
      const result = proposal.criteria[0];
      if (result) results.set(task.criterion.id, result);
      questions.push(...proposal.questionsForTeacher);
    } else {
      lastFailure = cause;
      failures.set(task.parentIndex, cause);
    }
    pending[task.parentIndex] = pending[task.parentIndex]! - 1;
    const parent = request.rubric.criteria[task.parentIndex]!;
    const result = assembleDiagramParent(parent, tasks.filter(item => item.parentIndex === task.parentIndex), results);
    const parentFinished = pending[task.parentIndex] === 0;
    await request.onSubcriterion?.({ completed: ++completed, total: tasks.length, parentIndex: task.parentIndex,
      title: parent.title + (task.subcriterionId ? ' · ' + (task.criterion.subcriteria?.[0]?.title ?? '') : ''), proposal: result });
    if (!parentFinished) return;
    if (result) await request.onCriterion?.(task.parentIndex, parent.title, {
      summary: 'Proposition visuelle à vérifier.', criteria: [result],
      questionsForTeacher: result.questionForTeacher ? [result.questionForTeacher] : [],
      finalScore: result.points, ...(result.assessmentStatus === 'not-evaluated' ? { scoreIncomplete: true } : {}),
    });
    if (failures.has(task.parentIndex)) await request.onCriterionFailure?.(task.parentIndex, failures.get(task.parentIndex));
  };
  const originalIds = new Map(remaining.map(task => [task.criterion.id, request.rubric.criteria[task.parentIndex]!.id]));
  const taskShortcut: DiagramCriterionShortcut | undefined = shortcut
    && ((task, signal, activity, _source, preparePages, shared, schedule) => shortcut(task, signal, activity, originalIds.get(task.id), preparePages, shared, schedule));
  try {
    await gradeDiagramImages(provider, {
      ...request, rubric: { ...request.rubric, criteria: remaining.map(task => task.criterion) },
      execution: { ...request.execution!, granularity: 'criterion', contextMode: 'independent' },
      diagnosticTargetKind: 'subcriterion',
      callScopes: remaining.map(task => {
        const parent = request.rubric.criteria[task.parentIndex]!;
        return { criterionId: parent.id, criterionPosition: task.parentIndex, subcriterionId: task.subcriterionId,
          subcriterionPosition: getRubricSubcriteria(parent).findIndex(sub => sub.id === task.subcriterionId) };
      }),
      diagnosticPositions: { indices: remaining.map(task => tasks.indexOf(task) + 1), total: tasks.length },
      inspectionKey: index => {
        const task = remaining[index]!;
        return JSON.stringify([request.rubric.criteria[task.parentIndex]!.id, task.subcriterionId ?? null]);
      },
      onCriterion: async (index, _title, proposal) => {
        if (proposal) return finish(index, proposal);
        const task = remaining[index]!;
        if (started.has(task.parentIndex)) return;
        started.add(task.parentIndex);
        await request.onCriterion?.(task.parentIndex, request.rubric.criteria[task.parentIndex]!.title);
      },
      onCriterionFailure: (index, cause) => finish(index, undefined, cause),
      onCriterionAttempt: event => {
        const task = remaining[event.index]!;
        return request.onCriterionAttempt?.({ ...event, index: task.parentIndex,
          criterionId: request.rubric.criteria[task.parentIndex]!.id, subcriterionId: task.subcriterionId ??
            (task.criterion.subcriteria?.length === 1 ? task.criterion.subcriteria[0]?.id : undefined) });
      },
    }, true, onActivity, allowSmartZoom, taskShortcut);
  } catch (cause) {
    request.signal?.throwIfAborted();
    if (!results.size || completed !== tasks.length || cause !== lastFailure) throw cause;
  }
  if (!results.size) throw lastFailure ?? new Error('Aucun sous-critère évalué.');
  return assembleDiagramProposal(request.rubric, tasks, results, questions);
}
