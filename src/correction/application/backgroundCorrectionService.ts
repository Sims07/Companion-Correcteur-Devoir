import { correctScientificDiagramDirect } from './directScientificDiagramCorrection.ts';
import { hasAdoptedDiagramStrategy, operationalAiConfiguration } from '../domain/operationalConfiguration.ts';
import { supportsSharedResponsesContext } from '../../shared/domain/sharedResponsesContext.ts';
import { resolveDiagramGranularity } from '../../shared/domain/criterionConcurrency.ts';
import { resolveCriterionLevel } from '../../shared/domain/concurrencyCalibration.ts';
import { placeAnnotationsAfterRotation, restoreCopyAnnotations } from '../domain/copyAnnotationFeature.ts';
import { parseGradingProposal, toReviewedCriteria } from '../domain/grading.ts';
import { createDecisionDiagramShortcut } from '../ports/decisionDiagramShortcut.ts';
import { canUseHybridVisualLogprobs, createHybridDiagramShortcut } from '../ports/hybridDiagramShortcut.ts';
import { gradeDiagramImages } from '../ports/gradeDiagramImages.ts';
import { directDiagramAssignmentIssue } from '../domain/directDiagramAssignment.ts';
import { sumGradeScores } from '../../shared/domain/scorePrecision.ts';

import { toBackgroundJobOverview, toBackgroundJobSummary, type BackgroundCorrectionJob, type BackgroundJobSummary } from '../domain/backgroundCorrection.ts';
import type { Rubric } from '../domain/rubric.ts';
import type { BackgroundCorrectionRepository } from '../ports/backgroundCorrectionRepository.ts';
import type { GradingProgressEvent, OllamaSettings } from '../ports/aiProvider.ts';
import type { OllamaGateway } from '../ports/correctionWorkspace.ts';
import { resolveIdentifiedCopyLabel, type StudentIdentity } from '../domain/studentIdentity.ts';
import { partitionScientificRubric, mergeScientificDiagramCriteria } from '../domain/scientificRubricRouting.ts';
import { mergeDecisionScientificDiagramCriteria } from '../domain/scientificDiagramDecisions.ts';
import { routeScientificPages } from '../domain/scientificPageClassification.ts';
import type { ScientificDiagramAnalyzer } from '../ports/scientificDiagramAnalysis.ts';

// Abort requests that stop producing any response, without limiting slow but active
// local inference. A single page or criterion can legitimately take several minutes.
const MODEL_INACTIVITY_LIMIT_MS = 20 * 60_000;

class ModelUnresponsiveError extends Error {}

async function withModelInactivityTimeout<T>(
  controller: AbortController,
  execute: (markActivity: () => void) => Promise<T>,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let rejectTimeout!: (error: Error) => void;
  const timeout = new Promise<never>((_resolve, reject) => { rejectTimeout = reject; });
  let rejectCancellation!: (error: Error) => void;
  const cancellation = new Promise<never>((_resolve, reject) => { rejectCancellation = reject; });
  const onAbort = () => rejectCancellation(new DOMException('Traitement interrompu.', 'AbortError'));
  controller.signal.addEventListener('abort', onAbort, { once: true });
  const markActivity = () => {
    if (timer) clearTimeout(timer);
    if (controller.signal.aborted) return;
    timer = setTimeout(() => {
      // Reject before aborting so the service distinguishes inactivity from a
      // deliberate stop and exposes a retry instead of re-queuing silently.
      rejectTimeout(new ModelUnresponsiveError('Le modèle IA ne répond plus. Vous pouvez relancer la correction.'));
      controller.abort();
    }, MODEL_INACTIVITY_LIMIT_MS);
  };
  markActivity();
  try {
    return await Promise.race([execute(markActivity), timeout, cancellation]);
  } finally {
    if (timer) clearTimeout(timer);
    controller.signal.removeEventListener('abort', onAbort);
  }
}

export interface BackgroundCorrectionService {
  enqueue(job: BackgroundCorrectionJob, settings: OllamaSettings): Promise<void>;
  enqueueBatch?(jobs: AsyncIterable<BackgroundCorrectionJob>, settings: OllamaSettings): Promise<void>;
  updateImages(jobId: string, images: BackgroundCorrectionJob['images'], rotationAngles: NonNullable<BackgroundCorrectionJob['rotationAngles']>, settings: OllamaSettings): Promise<void>;
  listJobs(assignmentId?: string): Promise<BackgroundCorrectionJob[]>;
  listJobOverviews?(assignmentId?: string): Promise<BackgroundCorrectionJob[]>;
  getJob?(id: string): Promise<BackgroundCorrectionJob | null>;
  listJobSummaries(assignmentId?: string): Promise<BackgroundJobSummary[]>;
  prewarm(settings: OllamaSettings): Promise<void>;
  pauseAndWait(modelToKeepWarm?: string): Promise<void>;
  stopAndWait(): Promise<void>;
  resume(assignmentId: string): void;
  processPending(settings: OllamaSettings, assignmentId: string, releaseHeld?: boolean | readonly string[], signal?: AbortSignal): Promise<void>;
  subscribe(listener: (jobs: BackgroundCorrectionJob[]) => void): () => void;
  subscribeOverviews?(listener: (jobs: BackgroundCorrectionJob[]) => void): () => void;
  subscribeSummaries(listener: (jobs: BackgroundJobSummary[]) => void): () => void;
  markForReview(jobId: string): Promise<void>;
  renameJob(jobId: string, label: string): Promise<void>;
  saveReviewDraft(jobId: string, reviewDraft: BackgroundCorrectionJob['reviewDraft'], teacherQuestionsDraft: string, copyAnnotations?: BackgroundCorrectionJob['copyAnnotations']): Promise<void>;
  markCompleted(jobId: string): Promise<void>;
  remove(jobId: string): Promise<void>;
  retry(jobId: string, settings: OllamaSettings, gradingFlow?: BackgroundCorrectionJob['gradingFlow'], overrides?: { rubric: Rubric; question: string; deferStart?: boolean }): Promise<void>;
  retryDiagramCriterion(jobId: string, criterionId: string, settings: OllamaSettings): Promise<void>;
  setAutomatic(enabled: boolean, settings: OllamaSettings, assignmentId: string): Promise<void>;
}

function directDiagramSettings(job: BackgroundCorrectionJob, settings: OllamaSettings) {
  const visual = job.executionSnapshot?.diagram ?? settings.executionSnapshot?.diagram ?? settings;
  return { endpoint: visual.endpoint, analysisModel: visual.analysisModel ?? job.analysisModel,
    correctionMethod: visual.correctionMethod ?? job.correctionMethod ?? 'generative' };
}

function mergeCriteria(previous: BackgroundCorrectionJob['partialCriteria'], next: BackgroundCorrectionJob['partialCriteria']) {
  const byId = new Map(previous.map((criterion) => [criterion.criterionId, criterion]));
  for (const criterion of next) byId.set(criterion.criterionId, criterion);
  return [...byId.values()];
}

function remainingRubric(rubric: Rubric, completed: BackgroundCorrectionJob['partialCriteria']): Rubric {
  const done = new Set(completed.map((criterion) => criterion.criterionId));
  return { ...rubric, criteria: rubric.criteria.filter((criterion) => !done.has(criterion.id)) };
}

function createProposal(rubric: Rubric, criteria: BackgroundCorrectionJob['partialCriteria']): NonNullable<BackgroundCorrectionJob['proposal']> {
  const ordered = [...criteria].sort((left, right) => rubric.criteria.findIndex((item) => item.id === left.criterionId) - rubric.criteria.findIndex((item) => item.id === right.criterionId));
  return {
    summary: 'Correction préparée en arrière-plan : vérifiez les propositions avant de les valider.',
    criteria: ordered,
    questionsForTeacher: ordered.flatMap((criterion) => criterion.questionForTeacher ? [criterion.questionForTeacher] : []),
    finalScore: sumGradeScores(ordered.flatMap(criterion => criterion.assessmentStatus !== 'not-evaluated' ? [criterion.points]
      : criterion.independentSubcriteria ? (criterion.subcriteria ?? []).filter(sub => sub.assessmentStatus !== 'not-evaluated').map(sub => sub.points) : [])),
    scoreIncomplete: ordered.length !== rubric.criteria.length || ordered.some((criterion) => criterion.assessmentStatus === 'not-evaluated'),
  };
}

export function createBackgroundCorrectionService(
  repository: BackgroundCorrectionRepository,
  workspace: OllamaGateway,
  diagramAnalysis?: ScientificDiagramAnalyzer,
): BackgroundCorrectionService {
  let paused = false;
  let foregroundPriority = false;
  let autoEnabled = true;
  let activeLoop: Promise<void> | null = null;
  let activeLoopAssignmentId: string | null = null;
  const settingsByAssignment = new Map<string, OllamaSettings>();
  // Only teacher-provided reference subjects are reusable, never student copies.
  // Keep the cache in this worker session: do not reuse text across restarts or
  // changed Ollama endpoints/models without a fresh reading.
  const subjectTranscriptionCache = new Map<string, string>();

  async function getSubjectCacheKey(job: BackgroundCorrectionJob, settings: OllamaSettings): Promise<string | null> {
    if (job.correctionMode !== 'separate' || job.subjectImages.length === 0) return null;
    const fingerprint = await repository.fingerprintImages(job.subjectImages);
    return JSON.stringify([
      job.assignmentId,
      settings.endpoint.trim().replace(/[/]+$/, ''),
      settings.apiCompatible === true,
      settings.visionModel?.trim() || job.visionModel,
      settings.transcriptionTokenLimit ?? 2048,
      settings.transcriptionPromptMode ?? 'auto',
      settings.transcriptionRepeatPenalty ?? 1.05,
      settings.transcriptionPenaltyParameter ?? 'none',
      settings.transcriptionFrequencyPenalty ?? null,
      fingerprint,
    ]);
  }

  function rememberSubject(cacheKey: string | null, text: string): void {
    // Never spread a potentially truncated or unverified transcription across copies.
    if (cacheKey && text.trim() && !text.includes('[LECTURE DOUTEUSE')) {
      subjectTranscriptionCache.set(cacheKey, text);
    }
  }
  let prewarmUntil = 0;
  let prewarmKey = '';
  let prewarmPromise: Promise<void> | null = null;
  let prewarmAbortController: AbortController | null = null;
  let prewarmInFlightModel: string | null = null;
  let foregroundPriorityEpoch = 0;
  let prewarmInFlightKey = '';
  let prewarmFailedKey = '';
  let prewarmFailureCount = 0;
  let prewarmRetryAt = 0;
  let activeRequestAbortController: AbortController | null = null;
  const stagingIds = new Set<string>();
  const listeners = new Set<(jobs: BackgroundCorrectionJob[]) => void>();
  const overviewListeners = new Set<(jobs: BackgroundCorrectionJob[]) => void>();
  const summaryListeners = new Set<(jobs: BackgroundJobSummary[]) => void>();

  async function notifySubscribers(): Promise<void> {
    // Legacy full-image listeners are supported, but the teacher UI subscribes
    // to compact queue projections so progress writes do not getAll every photo.
    if (listeners.size) {
      const jobs = await repository.listJobs();
      for (const listener of listeners) listener(jobs.filter(job => !stagingIds.has(job.id)));
    }
    if (overviewListeners.size || summaryListeners.size) {
      const overviews = (repository.listJobOverviews
        ? await repository.listJobOverviews()
        : (await repository.listJobs()).map(toBackgroundJobOverview)).filter(job => !stagingIds.has(job.id));
      for (const listener of overviewListeners) listener(overviews);
      if (summaryListeners.size) {
        const summaries = overviews.map(toBackgroundJobSummary);
        for (const listener of summaryListeners) listener(summaries);
      }
    }
  }

  async function readStoredJob(id: string): Promise<BackgroundCorrectionJob | null> {
    return repository.getJob
      ? repository.getJob(id)
      : (await repository.listJobs()).find((job) => job.id === id) ?? null;
  }

  async function persist(job: BackgroundCorrectionJob): Promise<void> {
    await repository.saveJob(job);
    await notifySubscribers();
  }

  function recoveredFields(job: BackgroundCorrectionJob) {
    // No worker survives a reload. Do not recover a job owned by the active loop.
    const interrupted = job.status === 'processing' && activeLoopAssignmentId !== job.assignmentId;
    const label = job.studentIdentity && !job.labelManuallyEdited && (job.status !== 'processing' || interrupted)
      ? resolveIdentifiedCopyLabel(job.label, job.studentIdentity, job.images[0]?.fileName)
      : job.label;
    return { interrupted, label };
  }

  function recoveredJob(job: BackgroundCorrectionJob): BackgroundCorrectionJob | undefined {
    const { interrupted, label } = recoveredFields(job);
    if (!interrupted && label === job.label) return undefined;
    return {
      ...job,
      label,
      ...(interrupted ? {
        status: 'failed' as const,
        activeCriterionId: null,
        retryDiagramCriterionId: undefined,
        error: 'La correction a été interrompue. Vous pouvez la relancer.',
        ...(job.partialCriteria.length ? { proposal: createProposal(job.rubric, job.partialCriteria) } : {}),
      } : {}),
      updatedAt: new Date().toISOString(),
    };
  }

  type Recovery = { overview: BackgroundCorrectionJob; changed: boolean } | null;
  let recoveryTail = Promise.resolve();
  const recovering = new Map<string, Promise<Recovery>>();
  function recoverOverview(id: string): Promise<Recovery> {
    const existing = recovering.get(id);
    if (existing) return existing;
    // Scoped and global lists can overlap at startup. Share each repair, and
    // never bring more than one canonical job into memory at the same time.
    const task = recoveryTail.then(() => repository.reconcileJobOverview!(id, job =>
      stagingIds.has(id) ? undefined : recoveredJob(job))).finally(() => { recovering.delete(id); });
    recoveryTail = task.then(() => undefined, () => undefined);
    recovering.set(id, task);
    return task;
  }

  async function listOverviewJobs(assignmentId?: string): Promise<BackgroundCorrectionJob[]> {
    if (!repository.listJobOverviews) {
      return (await listWithIdentifiedLabels(assignmentId)).map(toBackgroundJobOverview);
    }
    const overviews = (await repository.listJobOverviews(assignmentId)).filter(job => !stagingIds.has(job.id));
    const affected = overviews.filter(job => {
      const { interrupted, label } = recoveredFields(job);
      return interrupted || label !== job.label;
    });
    if (!affected.length) return overviews;
    if (!repository.reconcileJobOverview) return (await listWithIdentifiedLabels(assignmentId)).map(toBackgroundJobOverview);
    const repaired = new Map(await Promise.all(
      affected.map(async job => [job.id, await recoverOverview(job.id)] as const),
    ));
    if ([...repaired.values()].some(result => result?.changed)) await notifySubscribers();
    return overviews.flatMap(job => {
      if (stagingIds.has(job.id)) return [];
      if (repaired.has(job.id)) {
        const repairedOverview = repaired.get(job.id)?.overview;
        return repairedOverview && (!assignmentId || repairedOverview.assignmentId === assignmentId) ? [repairedOverview] : [];
      }
      return [job];
    });
  }

  /** Compatibility for callers that explicitly request full jobs or alternative repositories. */
  async function listWithIdentifiedLabels(assignmentId?: string): Promise<BackgroundCorrectionJob[]> {
    const jobs = (await repository.listJobs(assignmentId)).filter(job => !stagingIds.has(job.id));
    let changed = false;
    const normalized: BackgroundCorrectionJob[] = [];
    for (const job of jobs) {
      const updated = recoveredJob(job);
      if (updated) {
        await repository.saveJob(updated);
        changed = true;
      }
      normalized.push(updated ?? job);
    }
    if (changed) await notifySubscribers();
    return normalized;
  }

  async function run(settings: OllamaSettings, assignmentId: string): Promise<void> {
    settingsByAssignment.set(assignmentId, settings);
    // Do not compete with an idle prewarm on a CPU-only machine. Reuse the
    // same-model load, or cancel an obsolete load after settings changed.
    if (prewarmPromise) {
      const wantedKey = [settings.endpoint, 'ollama', settings.visionModel, settings.analysisModel].join('|');
      if (wantedKey !== prewarmInFlightKey) prewarmAbortController?.abort();
      await prewarmPromise.catch(() => undefined);
    }
    if (activeLoop) {
      // A correction already started for another assignment must finish (or be
      // stopped) before the requested assignment can use the model. Never join
      // that loop and silently leave this assignment's copies pending.
      if (activeLoopAssignmentId === assignmentId) return activeLoop;
      await activeLoop;
      if (!paused && !foregroundPriority) {
        await run(settingsByAssignment.get(assignmentId) ?? settings, assignmentId);
      }
      return;
    }
    if (paused || foregroundPriority) return;
    activeLoopAssignmentId = assignmentId;
    activeLoop = (async () => {
      while (!paused && !foregroundPriority) {
        const job = repository.getNextPendingJob
          ? await repository.getNextPendingJob(assignmentId)
          : (await repository.listJobs(assignmentId))
            .filter((candidate) => !candidate.holdForTeacher && (candidate.status === 'pending' || candidate.status === 'processing'))
            .sort((left, right) => left.createdAt.localeCompare(right.createdAt))[0];
        if (!job) break;
        const assignmentSettings = settingsByAssignment.get(assignmentId) ?? settings;
        const executionSnapshot = job.executionSnapshot ?? assignmentSettings.executionSnapshot;
        const jobSettings: OllamaSettings = executionSnapshot
          ? job.gradingFlow === 'scientific-diagram-direct' ? executionSnapshot.diagram : executionSnapshot.standard
          : assignmentSettings;
        const diagramSettings = executionSnapshot?.diagram ?? jobSettings;
        const fingerprint = job.imageFingerprint ?? await repository.fingerprintImages(job.images);
        const cachedTranscription = job.transcription ?? null;
        let current: BackgroundCorrectionJob = {
          ...job,
          executionSnapshot,
          correctionMethod: executionSnapshot ? jobSettings.correctionMethod : job.correctionMethod,
          visionModel: jobSettings.visionModel?.trim() || job.visionModel,
          analysisModel: jobSettings.analysisModel?.trim() || job.analysisModel,
          thinking: jobSettings.thinking ?? job.thinking,
          imageFingerprint: fingerprint,
          transcription: cachedTranscription,
          activeCriterionId: null,
          status: 'processing',
          phase: cachedTranscription ? 'grading' : 'preparation',
          updatedAt: new Date().toISOString(),
          error: null,
        };
        await persist(current);
        const requestAbortController = new AbortController();
        activeRequestAbortController = requestAbortController;
        const fallbackIds = new Set(current.diagramFallbacks ?? []);
        const noteDiagramFallback = (id: string) => {
          fallbackIds.add(id);
          current = { ...current, diagramFallbacks: [...fallbackIds] };
        };
        try {
          if (current.gradingFlow === 'scientific-diagram-direct') {
            // A scientific diagram assignment uses the same one-pass vision
            // engine as the laboratory, never OCR or double analysis.
            const split = Boolean(current.retryDiagramCriterionId) || jobSettings.criterionByCriterion === true
              || current.partialCriteria.length > 0 || jobSettings.hybridVisualLogprobs === true || jobSettings.hybridVisualChoice === true;
            current = { ...current, phase: 'grading', criterionByCriterion: split,
              activeCriterionId: null, updatedAt: new Date().toISOString() };
            await persist(current);
            // Use the exact direct-image provider contract. There is no OCR
            // pass and no separate scientific diagram analysis request.
            const method = jobSettings.correctionMethod ?? current.correctionMethod ?? 'generative';
            const issue = directDiagramAssignmentIssue(current.rubric, {
              endpoint: jobSettings.endpoint,
              analysisModel: jobSettings.analysisModel ?? current.analysisModel,
              correctionMethod: method,
            });
            if (issue) throw new Error(issue);
            const model = jobSettings.analysisModel ?? current.analysisModel;
            if (jobSettings.hybridVisualChoice && !canUseHybridVisualLogprobs({ ...jobSettings, analysisModel: model, correctionMethod: method })) {
              throw new Error('La correction hybride sans logprobs nécessite un profil génératif compatible Responses local.');
            }
            const shortcut = jobSettings.hybridVisualChoice && !current.retryDiagramCriterionId
              ? createDecisionDiagramShortcut({ ...jobSettings, analysisModel: model, correctionMethod: method },
                current.images, current.question, workspace.probeVisualChoice?.bind(workspace))
              : createHybridDiagramShortcut({
                ...jobSettings, analysisModel: model, correctionMethod: method,
                // A teacher explicitly retrying a criterion requests a full analysis.
                hybridVisualLogprobs: !current.retryDiagramCriterionId && jobSettings.hybridVisualLogprobs === true,
              }, current.images, current.question, workspace.probeVisualLogprobs?.bind(workspace));
            await withModelInactivityTimeout(requestAbortController, () =>
              workspace.checkReady({ ...jobSettings, model }));
            if (requestAbortController.signal.aborted) throw new DOMException('Traitement interrompu.', 'AbortError');
            const createProvider = () => workspace.createProvider({
              ...jobSettings,
              visionModel: current.visionModel,
              analysisModel: model,
              thinking: current.thinking,
              criterionByCriterion: split,
              correctionMethod: 'generative',
              diagnosticStrategy: 'single',
            });
            const previous = current.partialCriteria;
            const outstanding = remainingRubric(current.rubric, previous.filter(
              criterion => criterion.assessmentStatus !== 'not-evaluated'));
            const requested = current.retryDiagramCriterionId
              ? { ...outstanding, criteria: outstanding.criteria.filter(criterion => criterion.id === current.retryDiagramCriterionId) }
              : outstanding;
            const signal = requestAbortController.signal;
            let progressWrite = Promise.resolve();
            const saveProgress = async (activeCriterionId: string | null, criteria: BackgroundCorrectionJob['partialCriteria']) => {
              signal.throwIfAborted();
              const partialCriteria = mergeCriteria(current.partialCriteria, criteria);
              current = { ...current, activeCriterionId, partialCriteria,
                completedCriteria: partialCriteria.filter(criterion => criterion.assessmentStatus !== 'not-evaluated').length,
                updatedAt: new Date().toISOString() };
              await persist(current);
            };
            const updateProgress = (id: string | null, criteria: BackgroundCorrectionJob['partialCriteria']) => {
              progressWrite = progressWrite.then(() => saveProgress(id, criteria));
              return progressWrite;
            };
            const level = resolveCriterionLevel({
              ...jobSettings, analysisModel: model, apiCompatible: !!jobSettings.apiCompatible,
              analysisThinking: !!current.thinking, analysisReasoningEffort: jobSettings.thinkingLevel,
            }, current.rubric.criteria.length);
            const localSharedDiagramContext = split && jobSettings.sharedResponsesCorrection === true &&
              !jobSettings.hybridVisualLogprobs && supportsSharedResponsesContext(jobSettings);
            const granularity = jobSettings.hybridVisualChoice || localSharedDiagramContext ? 'subcriterion' : resolveDiagramGranularity(jobSettings.diagramGranularity, level, current.rubric.criteria.length);
            if (jobSettings.smartZoom && !current.inspectionCheckpoint) {
              current = { ...current, inspectionCheckpoint: { copy: { used: 0, limit: jobSettings.smartZoomCopyBudget ?? 12 }, leaves: {} } };
            }
            const assessment = requested.criteria.length > 0
              ? await withModelInactivityTimeout(requestAbortController, markActivity => gradeDiagramImages(createProvider(), {
                execution: { level, granularity, createProvider,
                  ...(executionSnapshot?.diagram.independentDiagramContext && { contextMode: 'independent' as const }) },
                historicalZoom: executionSnapshot?.diagram.historicalZoom,
                reviewDiagramFacts: executionSnapshot?.diagram.reviewDiagramFacts,
                onGenerativeDiagramLeaf: noteDiagramFallback,
                callScheduling: jobSettings.callScheduling, localSharedDiagramContext,
                assignmentId: current.assignmentId, copyId: current.id,
                multimodalPrefixMode: jobSettings.multimodalPrefixMode,
                previousCriteria: previous, inspectionCheckpoint: current.inspectionCheckpoint,
                inspectionConcurrency: jobSettings.inspectionConcurrency,
                smartZoomCopyBudget: jobSettings.smartZoomCopyBudget, smartZoomRejections: jobSettings.smartZoomRejections,
                onSubcriterion: event => { markActivity(); return updateProgress(null, event.proposal ? [event.proposal] : []); },
                question: current.question, images: current.images, rubric: requested, signal,
                onCriterion: (index, _title, result) => {
                  markActivity();
                  return updateProgress(result ? null : requested.criteria[index]!.id, result?.criteria ?? []);
                },
                onCriterionFailure: async () => {
                  markActivity();
                  await updateProgress(null, []);
                },
              }, split, markActivity, jobSettings.smartZoom === true, shortcut))
              : null;
            signal.throwIfAborted();
            const partialCriteria = mergeCriteria(previous, assessment?.criteria ?? []);
            const proposal = assessment && previous.length === 0 && requested.criteria.length === current.rubric.criteria.length
              ? assessment
              : createProposal(current.rubric, partialCriteria);
            const complete = !proposal.scoreIncomplete;
            const reviewDraft = current.reviewDraft && toReviewedCriteria(proposal).map(criterion =>
              current.reviewDraft?.find(item => item.criterionId === criterion.criterionId
                && item.assessmentStatus !== 'not-evaluated') ?? criterion);
            await persist({
              ...current,
              transcription: null,
              partialCriteria: proposal.criteria,
              completedPages: current.images.length,
              completedCriteria: proposal.criteria.filter(criterion => criterion.assessmentStatus !== 'not-evaluated').length,
              activeCriterionId: null,
              retryDiagramCriterionId: undefined,
              proposal,
              reviewDraft,
              status: complete ? 'ready' : 'needs-review',
              phase: 'complete',
              updatedAt: new Date().toISOString(),
              error: complete ? null : 'Certains critères restent à évaluer. Vous pouvez les relancer individuellement.',
            });
            if (activeRequestAbortController === requestAbortController) activeRequestAbortController = null;
            continue;
          }
          const subjectCacheKey = await getSubjectCacheKey(current, jobSettings);
          if (subjectCacheKey && !current.subjectTranscription) {
            // Only cache OCR observed from this session, not an unverified
            // subjectTranscription supplied by an older saved job.
            const reusableSubject = subjectTranscriptionCache.get(subjectCacheKey);
            if (reusableSubject) {
              current = { ...current, subjectTranscription: reusableSubject, updatedAt: new Date().toISOString() };
              await persist(current);
            }
          }
          let textPageNumbers = current.images.map((_, index) => index + 1);
          const visualRubric = partitionScientificRubric(current.rubric);
          if (visualRubric.diagramCriteria.length > 0) {
            if (current.correctionMode === 'separate' && !current.subjectTranscription && current.subjectImages.length > 0) {
              const reader = workspace.createProvider({ ...jobSettings, visionModel: current.visionModel, analysisModel: current.analysisModel, thinking: current.thinking });
              const subject = await withModelInactivityTimeout(requestAbortController, () => reader.generate({
                question: 'Transcrire fidèlement le sujet de référence sans résoudre les exercices.',
                rubric: '{"title":"Sujet de référence","criteria":[]}',
                images: current.subjectImages,
                subjectImages: current.subjectImages,
                visionOnly: true,
                subjectOnly: true,
              }, undefined, undefined, undefined, undefined, undefined, undefined, undefined, requestAbortController.signal));
              if (!subject.trim()) throw new Error('Le sujet de référence n’a pas pu être lu : aucune note ne peut en dépendre.');
              rememberSubject(subjectCacheKey, subject);
              current = { ...current, subjectTranscription: subject, updatedAt: new Date().toISOString() };
              await persist(current);
            }
            if (!diagramAnalysis) throw new Error('Le parcours de correction des schémas scientifiques n’est pas configuré. Aucune note visuelle ne sera estimée à partir de la seule transcription.');
            let classifications = current.scientificPageClassifications;
            if (!classifications || classifications.length !== current.images.length) {
              // Older cached transcriptions may include pages that must now be assessed visually.
              current = { ...current, transcription: null, scientificDiagramAnalysis: null, phase: 'preparation' };
              classifications = await withModelInactivityTimeout(requestAbortController, () => diagramAnalysis.classifyPages({
                images: current.images,
                model: current.visionModel,
                endpoint: jobSettings.endpoint,
                apiKey: jobSettings.apiKey ?? '',
                apiCompatible: jobSettings.apiCompatible,
                signal: requestAbortController.signal,
              }));
            }
            const routing = routeScientificPages(classifications, current.images.length);
            textPageNumbers = routing.textPageNumbers;
            const transcriptionPageNumbersKey = textPageNumbers.join('|');
            if (current.transcriptionPageNumbers?.join('|') !== transcriptionPageNumbersKey) {
              current = {
                ...current,
                transcription: null,
                transcriptionPageNumbers: textPageNumbers,
              };
            }
            let visualAnalysis = current.scientificDiagramAnalysis ?? null;
            const diagramRubric = remainingRubric({ ...current.rubric, criteria: visualRubric.diagramCriteria }, current.partialCriteria);
            let gradedDiagrams: Parameters<typeof mergeScientificDiagramCriteria>[3];
            if (routing.diagramPageNumbers.length > 0 && diagramRubric.criteria.length > 0) {
              const images = routing.diagramPageNumbers.map((pageNumber) => current.images[pageNumber - 1]);
              try {
                if (executionSnapshot && hasAdoptedDiagramStrategy(executionSnapshot)) {
                  const visualProposal = await withModelInactivityTimeout(requestAbortController, (onActivity) =>
                    correctScientificDiagramDirect(workspace, {
                      images, assignmentId: current.assignmentId, copyId: current.id,
                      rubric: { ...diagramRubric, criteria: diagramRubric.criteria.map(criterion => ({ ...criterion, analysisMode: 'scientific-diagram' })) },
                      question: current.subjectTranscription
                        ? current.question + '\nSujet de référence : ' + current.subjectTranscription : current.question,
                      configuration: operationalAiConfiguration(executionSnapshot.diagram),
                      signal: requestAbortController.signal, onActivity, onGenerativeDiagramLeaf: noteDiagramFallback,
                    }));
                  gradedDiagrams = { proposal: visualProposal, sourcePages: routing.diagramPageNumbers };
                } else if (!visualAnalysis) {
                  visualAnalysis = await withModelInactivityTimeout(requestAbortController, () => diagramAnalysis.analyze({
                    images, pageNumbers: routing.diagramPageNumbers, question: current.question,
                    ...(current.subjectTranscription ? { subjectTranscription: current.subjectTranscription } : {}),
                    rubric: diagramRubric,
                    model: executionSnapshot ? diagramSettings.analysisModel ?? current.visionModel : current.visionModel,
                    endpoint: diagramSettings.endpoint,
                    apiKey: diagramSettings.apiKey ?? '',
                    apiCompatible: diagramSettings.apiCompatible,
                    omitReasoningParameter: diagramSettings.omitReasoningParameter,
                    signal: requestAbortController.signal,
                  }));
                }
              } catch (cause) {
                if (!executionSnapshot || requestAbortController.signal.aborted) throw cause;
                visualAnalysis = {
                  diagrams: routing.diagramPageNumbers.map(pageNumber => ({ id: 'page-' + pageNumber, pageNumber,
                    diagramType: 'schéma', summary: '', criteria: [], uncertainties: [] })),
                  criteria: [], overallUncertainties: [], warnings: ['Le modèle de schéma n’a pas pu terminer l’évaluation.'],
                };
              }
            }
            const mergeVisual = current.correctionMethod === 'decision' && !gradedDiagrams
              ? mergeDecisionScientificDiagramCriteria : mergeScientificDiagramCriteria;
            const visualProposal = mergeVisual(diagramRubric, null, visualAnalysis, gradedDiagrams);
            current = {
              ...current,
              scientificPageClassifications: classifications,
              scientificDiagramAnalysis: visualAnalysis,
              partialCriteria: mergeCriteria(current.partialCriteria, visualProposal.criteria),
              completedCriteria: mergeCriteria(current.partialCriteria, visualProposal.criteria).length,
              phase: 'grading',
              updatedAt: new Date().toISOString(),
            };
            await persist(current);
          }
          while (!paused) {
            const remaining = remainingRubric(current.rubric, current.partialCriteria);
            if (!remaining.criteria.length) break;
            const criterion = remaining.criteria[0];
            // Keep the historical single-criterion queue unless the teacher
            // opted into bounded workers or a shared parent for text.
            const textExecution = jobSettings.textCriteriaExecution;
            const method = current.correctionMethod ?? 'generative';
            const requestCriteria = method === 'decision'
              || (method === 'generative' && textExecution && (textExecution.concurrency > 1 || textExecution.sharedContext))
              ? remaining.criteria : [criterion];
            // Persist the real work item before inference: slow first responses
            // should not leave the teacher staring at a static 0/N counter.
            current = { ...current, activeCriterionId: criterion.id, updatedAt: new Date().toISOString() };
            await persist(current);
            const provider = workspace.createProvider({
              ...jobSettings,
              visionModel: current.visionModel,
              analysisModel: current.analysisModel,
              thinking: current.thinking,
              criterionByCriterion: true,
              correctionMethod: current.correctionMethod ?? 'generative',
              diagnosticStrategy: 'single',
            });
            let progressWrites = Promise.resolve();
            let progressWriteError: unknown = null;
            let markModelActivity: () => void = () => undefined;
            const queueProgress = (patch: Partial<BackgroundCorrectionJob>) => {
              // Inference can settle after an abort/timeout; late callbacks must
              // not overwrite the persisted failure and revive the spinner.
              if (requestAbortController.signal.aborted) return;
              markModelActivity();
              current = { ...current, ...patch, updatedAt: new Date().toISOString() };
              const snapshot = structuredClone(current);
              progressWrites = progressWrites.then(async () => {
                await persist(snapshot);
              }).catch((cause: unknown) => { progressWriteError = cause; });
            };
            let raw: string | null = null;
            let generationError: unknown;
            try {
              raw = await withModelInactivityTimeout(requestAbortController, (markActivity) => {
                markModelActivity = markActivity;
                return provider.generate(
                {
                  question: current.question,
                  rubric: JSON.stringify({ ...remaining, criteria: requestCriteria }),
                  images: current.transcription ? [] : textPageNumbers.map((pageNumber) => current.images[pageNumber - 1]),
                  ...(current.transcription ? { transcription: current.transcription } : {}),
                  pageNumbers: textPageNumbers,
                  totalPageCount: current.images.length,
                  ...(!current.transcription && !current.studentIdentity && current.images.length > 0 ? { identifyStudent: true, identityImage: current.images[0] } : {}),
                  ...(current.correctionMode === 'separate' ? { subjectImages: current.subjectImages, ...(current.subjectTranscription ? { subjectTranscription: current.subjectTranscription } : {}) } : {}),
                  detectTeacherAnnotations: current.detectTeacherAnnotations,
                  ...(current.detectTeacherAnnotations ? { teacherAnnotationImages: textPageNumbers.map((pageNumber) => current.originalImages[pageNumber - 1]), teacherAnnotationPageNumbers: textPageNumbers } : {}),
                },
                () => { markActivity(); },
                undefined,
                (text, kind) => {
                  if (kind === 'subject') {
                    rememberSubject(subjectCacheKey, text);
                    queueProgress({ subjectTranscription: text });
                  }
                  else if (kind === 'identity') {
                    try {
                      const studentIdentity = JSON.parse(text) as StudentIdentity;
                      queueProgress({
                        studentIdentity,
                        label: current.labelManuallyEdited ? current.label : resolveIdentifiedCopyLabel(current.label, studentIdentity, current.images[0]?.fileName),
                      });
                    } catch { /* Invalid identity metadata never changes the queued copy label. */ }
                  } else if (kind !== 'annotations' && kind !== 'warning') queueProgress({ transcription: text, transcriptionPageNumbers: textPageNumbers, phase: 'grading', completedPages: textPageNumbers.length });
                },
                undefined,
                (update) => {
                  if (update.status === 'started' || update.status === 'retrying') markModelActivity();
                  if (update.status === 'completed' && update.proposal) {
                    const partialCriteria = mergeCriteria(current.partialCriteria, [update.proposal]);
                    queueProgress({ partialCriteria, completedCriteria: partialCriteria.length, phase: 'grading' });
                  }
                },
                undefined,
                (event: GradingProgressEvent) => {
                  if (event.type === 'phase') {
                    queueProgress({ phase: event.phase });
                  }
                  if (event.type === 'page' && event.status !== 'started') queueProgress({ completedPages: Math.max(current.completedPages, event.pageIndex) });
                },
                requestAbortController.signal,
                );
              });
            } catch (cause) {
              generationError = cause;
            }
            await progressWrites;
            if (progressWriteError) throw progressWriteError;
            if (generationError) throw generationError;
            if (raw === null) throw new Error('Le modèle n’a retourné aucun résultat pour ce critère.');
            const parsed = parseGradingProposal(raw, { ...remaining, criteria: requestCriteria },
              method === 'generative' ? current.transcription ?? undefined : undefined);
            current = {
              ...current,
              partialCriteria: mergeCriteria(current.partialCriteria, parsed.criteria),
              completedCriteria: mergeCriteria(current.partialCriteria, parsed.criteria).length,
              activeCriterionId: null,
              phase: 'grading',
              updatedAt: new Date().toISOString(),
            };
            await persist(current);
          }
          if (paused) {
            await persist({ ...current, status: 'pending', activeCriterionId: null, updatedAt: new Date().toISOString() });
            break;
          }
          const proposal = createProposal(current.rubric, current.partialCriteria);
          const complete = current.partialCriteria.length === current.rubric.criteria.length
            && current.partialCriteria.every((criterion) => criterion.assessmentStatus !== 'not-evaluated');
          await persist({
            ...current,
            status: complete ? 'ready' : 'needs-review',
            activeCriterionId: null,
            phase: 'complete',
            proposal,
            updatedAt: new Date().toISOString(),
            error: complete ? null : 'Certains critères restent à vérifier.',
          });
          if (activeRequestAbortController === requestAbortController) activeRequestAbortController = null;
        } catch (cause) {
          const cancelled = requestAbortController.signal.aborted && !(cause instanceof ModelUnresponsiveError);
          await persist({
            ...current,
            // An LLM transport/generation failure is not a teacher-review
            // outcome, even when earlier criteria have completed.
            status: current.retryDiagramCriterionId && current.partialCriteria.length ? 'needs-review'
              : cancelled && !current.retryDiagramCriterionId ? 'pending' : 'failed',
            activeCriterionId: null,
            retryDiagramCriterionId: undefined,
            ...(current.partialCriteria.length ? { proposal: createProposal(current.rubric, current.partialCriteria) } : {}),
            updatedAt: new Date().toISOString(),
            error: cancelled ? 'Correction interrompue par l’enseignant. Vous pouvez la reprendre.' : cause instanceof Error ? cause.message : 'La correction en arrière-plan a échoué.'
          });
          if (activeRequestAbortController === requestAbortController) activeRequestAbortController = null;
        }
      }
    })().finally(() => { activeLoop = null; activeLoopAssignmentId = null; });
    return activeLoop;
  }

  const criterionRetries = new Set<string>();

  async function runRetry(settings: OllamaSettings, assignmentId: string) {
    autoEnabled = true;
    if (foregroundPriority) { settingsByAssignment.set(assignmentId, settings); return; }
    paused = false;
    await run(settings, assignmentId);
    // A retry can race with the final iteration of an already-running loop:
    // run() then joins that loop, which may have observed an empty queue just
    // before this job was persisted as pending. Re-check after the joined loop
    // settles so the retry cannot remain pending without a generation request.
    if (!paused && !foregroundPriority) {
      const remaining = repository.getNextPendingJob
        ? await repository.getNextPendingJob(assignmentId)
        : (await repository.listJobs(assignmentId)).find((item) => !item.holdForTeacher && (item.status === 'pending' || item.status === 'processing'));
      if (remaining) {
        await run(settings, assignmentId);
      }
    }
  }

  async function pendingJob(job: BackgroundCorrectionJob, settings: OllamaSettings): Promise<BackgroundCorrectionJob> {
    const executionSnapshot = job.executionSnapshot ?? settings.executionSnapshot;
    const snapshot = executionSnapshot ? structuredClone(executionSnapshot) : undefined;
    const fingerprint = await repository.fingerprintImages(job.images);
    return {
      ...job,
      ...(snapshot ? { executionSnapshot: snapshot } : {}),
      imageFingerprint: fingerprint,
      transcription: null,
      transcriptionPageNumbers: undefined,
      subjectTranscription: job.subjectTranscription,
      scientificPageClassifications: undefined,
      scientificDiagramAnalysis: null,
      studentIdentity: null,
      partialCriteria: [],
      completedPages: 0,
      completedCriteria: 0,
      proposal: null,
      status: 'pending',
      phase: 'preparation',
      error: null,
      updatedAt: new Date().toISOString(),
    };
  }

  return {
    async enqueue(job, settings) {
      if (!job.holdForTeacher) autoEnabled = settings.autoBackgroundCorrection !== false;
      const pending = await pendingJob(job, settings);
      await persist(pending);
      if (job.holdForTeacher) return;
      void (async () => {
        if (autoEnabled) {
          // The first useful OCR request itself loads the model.
          await run(settings, job.assignmentId);
        } else if (job.gradingFlow !== 'scientific-diagram-direct' || !pending.executionSnapshot) {
          // Manual mode can prewarm reading while the teacher prepares a text batch.
          try { await this.prewarm(settings); } catch { /* The correction reports provider errors later. */ }
        }
      })();
    },
    async enqueueBatch(jobs, settings) {
      const staged: Array<{ id: string; assignmentId: string; held: boolean; prewarm: boolean }> = [];
      try {
        // A staged job cannot be picked by the running worker. Until all files
        // are prepared successfully there are no queue notifications or AI calls.
        for await (const job of jobs) {
          const pending = await pendingJob(job, settings);
          stagingIds.add(job.id);
          staged.push({ id: job.id, assignmentId: job.assignmentId, held: Boolean(job.holdForTeacher), prewarm: job.gradingFlow !== 'scientific-diagram-direct' || !pending.executionSnapshot });
          await repository.saveJob({ ...pending, holdForTeacher: true });
        }
      } catch (cause) {
        // Preserve the previous all-or-nothing behavior for invalid files.
        try {
          for (const { id } of staged) await repository.deleteJob(id);
        } finally {
          for (const { id } of staged) stagingIds.delete(id);
        }
        await notifySubscribers();
        throw cause;
      }
      const released = staged.filter(job => !job.held);
      if (released.length) autoEnabled = settings.autoBackgroundCorrection !== false;
      try {
        for (const { id } of released) {
          const job = await readStoredJob(id);
          if (job) await repository.saveJob({ ...job, holdForTeacher: false });
        }
      } finally {
        for (const { id } of staged) stagingIds.delete(id);
        await notifySubscribers();
      }
      for (const assignmentId of new Set(released.map(job => job.assignmentId))) {
        if (autoEnabled) void run(settings, assignmentId);
        else if (released.some(job => job.assignmentId === assignmentId && job.prewarm)) void this.prewarm(settings).catch(() => undefined);
      }
    },
    listJobs: (assignmentId) => listWithIdentifiedLabels(assignmentId),
    listJobOverviews: (assignmentId) => listOverviewJobs(assignmentId),
    getJob: (id) => readStoredJob(id),
    listJobSummaries: async (assignmentId) => (await listOverviewJobs(assignmentId)).map(toBackgroundJobSummary),
    async prewarm(settings) {
      // A remote OpenAI-compatible endpoint must not receive background generation
      // requests just because a copy was imported or the application was opened.
      // The first real grading request is the availability signal in this mode.
      if (settings.apiCompatible || foregroundPriority || activeLoop) return;
      const key = [settings.endpoint, 'ollama', settings.visionModel, settings.analysisModel].join('|');
      if (key === prewarmKey && Date.now() < prewarmUntil) return;
      if (key === prewarmFailedKey && Date.now() < prewarmRetryAt) return;

      if (prewarmPromise) {
        if (prewarmInFlightKey === key) {
          // All concurrent callers share the same promise, including its failure.
          await prewarmPromise;
          return;
        }
        await prewarmPromise.catch(() => undefined);
        return this.prewarm(settings);
      }

      prewarmInFlightKey = key;
      prewarmInFlightModel = settings.visionModel?.trim() || null;
      const prewarmEpoch = foregroundPriorityEpoch;
      const controller = new AbortController();
      prewarmAbortController = controller;
      const operation = (async () => {
        await withModelInactivityTimeout(controller, () => workspace.checkReady({ ...settings, model: settings.visionModel }));
        // Same-model vision + analysis needs one metadata check, not two.
        const analysisConnection = settings.decisionConnection ?? settings;
        if (!analysisConnection.apiCompatible && settings.analysisModel?.trim()
          && (analysisConnection.endpoint !== settings.endpoint || settings.analysisModel.trim() !== settings.visionModel?.trim())) {
          await withModelInactivityTimeout(controller, () => workspace.checkReady({ ...analysisConnection, model: settings.analysisModel }));
        }
        if (controller.signal.aborted || foregroundPriority || prewarmEpoch !== foregroundPriorityEpoch || !settings.visionModel?.trim()) return;
        await withModelInactivityTimeout(controller, async () => { await workspace.prewarmModel?.(settings, settings.visionModel!, controller.signal); });
        if (controller.signal.aborted) return;
        prewarmKey = key;
        prewarmUntil = Date.now() + 5 * 60_000;
        prewarmFailedKey = '';
        prewarmFailureCount = 0;
        prewarmRetryAt = 0;
      })();
      prewarmPromise = operation;
      try {
        await operation;
      } catch (cause) {
        if (controller.signal.aborted) return;
        prewarmFailureCount = prewarmFailedKey === key ? prewarmFailureCount + 1 : 1;
        prewarmFailedKey = key;
        const backoff = [30_000, 60_000, 300_000][Math.min(prewarmFailureCount - 1, 2)];
        prewarmRetryAt = Date.now() + backoff;
        throw cause;
      } finally {
        if (prewarmPromise === operation) {
          prewarmPromise = null;
          prewarmInFlightKey = '';
          prewarmInFlightModel = null;
        }
        if (prewarmAbortController === controller) prewarmAbortController = null;
      }
    },
    async pauseAndWait(modelToKeepWarm) {
      foregroundPriorityEpoch += 1;
      foregroundPriority = true;
      paused = true;
      const sameModelIsPrewarming = Boolean(modelToKeepWarm && prewarmInFlightModel === modelToKeepWarm);
      if (prewarmPromise && !sameModelIsPrewarming) {
        prewarmAbortController?.abort();
        await prewarmPromise.catch(() => undefined);
      }
      if (activeLoop) await activeLoop;
      // Ollama retains resident models across the entire batch and on pause/stop.
      // Ollama manages resident models and evicts them when memory pressure requires it.
    },
    async stopAndWait() {
      paused = true;
      prewarmAbortController?.abort();
      activeRequestAbortController?.abort();
      if (activeLoop) await activeLoop;
      if (prewarmPromise) await prewarmPromise.catch(() => undefined);
      prewarmKey = '';
      prewarmUntil = 0;
    },
    resume(assignmentId) {
      foregroundPriority = false;
      paused = false;
      const settings = settingsByAssignment.get(assignmentId);
      if (autoEnabled && settings) void run(settings, assignmentId);
    },
    async processPending(settings, assignmentId, releaseHeld = false, signal) {
      signal?.throwIfAborted();
      if (releaseHeld) {
        const selected = releaseHeld === true ? null : new Set(releaseHeld);
        const held = (await listOverviewJobs(assignmentId))
          .filter(job => job.status === 'pending' && job.holdForTeacher && (!selected || selected.has(job.id)));
        for (const { id } of held) {
          signal?.throwIfAborted();
          const job = await readStoredJob(id);
          signal?.throwIfAborted();
          if (job?.holdForTeacher && job.status === 'pending') await persist({ ...job, holdForTeacher: false });
        }
      }
      signal?.throwIfAborted();
      // Manual launch explicitly resumes only the selected assignment's queue.
      foregroundPriority = false;
      paused = false;
      // No discarded "OK" generation on the critical correction path.
      await run(settings, assignmentId);
    },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    subscribeOverviews(listener) { overviewListeners.add(listener); return () => overviewListeners.delete(listener); },
    subscribeSummaries(listener) { summaryListeners.add(listener); return () => summaryListeners.delete(listener); },
    async updateImages(jobId, images, rotationAngles, settings) {
      const job = await readStoredJob(jobId);
      if (!job) throw new Error('Cette copie n’existe plus dans la file de correction.');
      if (job.status === 'processing' && !paused) throw new Error('Attendez la fin du traitement avant de réorienter cette copie.');
      if (job.status === 'completed') throw new Error('Une copie archivée ne peut plus être réorientée.');
      if (!images.length || images.length !== job.originalImages.length) throw new Error('La rotation doit conserver toutes les pages de la copie.');
      const copyAnnotations = images.reduce((notes, _image, index) => {
        const rotation = ((rotationAngles[index] ?? 0) - (job.rotationAngles?.[index] ?? 0) + 360) % 360;
        return rotation === 90 || rotation === 180 || rotation === 270
          ? placeAnnotationsAfterRotation(notes, index + 1, rotation) : notes;
      }, restoreCopyAnnotations(job.copyAnnotations, job.reviewDraft ?? []));
      const updated: BackgroundCorrectionJob = {
        ...job,
        images: structuredClone(images),
        rotationAngles: { ...rotationAngles },
        copyAnnotations,
        scientificPageClassifications: undefined,
        scientificDiagramAnalysis: null,
        transcription: null,
        transcriptionPageNumbers: undefined,
        partialCriteria: [],
        retryDiagramCriterionId: undefined,
        completedPages: 0,
        completedCriteria: 0,
        totalCriteria: job.rubric.criteria.length,
        proposal: null,
        imageFingerprint: null,
        status: 'pending',
        phase: 'preparation',
        error: null,
        updatedAt: new Date().toISOString(),
      };
      await persist(updated);
      if (job.holdForTeacher) return;
      settingsByAssignment.set(job.assignmentId, settings);
      autoEnabled = settings.autoBackgroundCorrection !== false;
      if (autoEnabled && !foregroundPriority) {
        void this.prewarm(settings).catch(() => undefined);
        void run(settings, job.assignmentId);
      }
    },
    async renameJob(jobId, label) {
      const nextLabel = label.trim();
      if (!nextLabel) throw new Error('Le nom de la copie ne peut pas être vide.');
      const job = await readStoredJob(jobId);
      if (!job) throw new Error('Cette copie n’existe plus dans la file de correction.');
      if (job.status === 'completed') throw new Error('Cette copie a déjà été archivée.');
      if (job.status === 'processing') throw new Error('Attendez la fin de l’analyse avant de renommer cette copie.');
      if (job.label === nextLabel && job.labelManuallyEdited) return;
      await persist({ ...job, label: nextLabel, labelManuallyEdited: true, updatedAt: new Date().toISOString() });
    },
    async markForReview(jobId) {
      const job = await readStoredJob(jobId);
      if (job) await persist({ ...job, status: 'reviewing', updatedAt: new Date().toISOString() });
    },
    async saveReviewDraft(jobId, reviewDraft, teacherQuestionsDraft, copyAnnotations) {
      const job = await readStoredJob(jobId);
      if (job) await persist({
        ...job,
        reviewDraft: structuredClone(reviewDraft ?? []),
        teacherQuestionsDraft,
        ...(copyAnnotations ? { copyAnnotations: structuredClone(copyAnnotations) } : {}),
        updatedAt: new Date().toISOString(),
      });
    },
    async remove(jobId) {
      const job = await readStoredJob(jobId);
      if (!job) return;
      if (job.status === 'processing') throw new Error('Cette copie est en cours de correction et ne peut pas être supprimée maintenant.');
      if (job.status === 'completed') throw new Error('Une correction archivée ne peut pas être retirée depuis la file de copies.');
      await repository.deleteJob(jobId);
      await notifySubscribers();
    },
    async markCompleted(jobId) {
      const job = await readStoredJob(jobId);
      if (job) await persist({ ...job, status: 'completed', updatedAt: new Date().toISOString() });
    },
    async retry(jobId, settings, gradingFlow, overrides) {
      if (criterionRetries.has(jobId)) return;
      const job = await readStoredJob(jobId);
      if (!job) return;
      // A queued attempt can be refreshed before its first run, but never
      // overwrite a snapshot the worker may already have picked up.
      if (overrides && (job.status === 'processing' || (job.status === 'pending' && activeLoop))) {
        throw new Error('Arrêtez les corrections en cours avant de relancer cette copie avec le barème actuel.');
      }
      if (!['failed', 'needs-review', 'reviewing', 'ready'].includes(job.status) && !(overrides && job.status === 'pending')) {
        if (overrides?.deferStart) throw new Error('Cette copie ne peut plus être préparée pour une nouvelle correction.');
        return;
      }
      if ((gradingFlow ?? job.gradingFlow) === 'scientific-diagram-direct') {
        const issue = directDiagramAssignmentIssue(overrides?.rubric ?? job.rubric, directDiagramSettings(job, settings));
        if (issue) throw new Error(issue);
      }
      await persist({
        ...job,
        // Migrate previously queued copies when their assignment now uses direct image grading.
        // Never infer this from scientific rubric items: ordinary assignments can mix text and diagrams.
        ...(gradingFlow ? { gradingFlow } : {}),
        ...(overrides ? { rubric: structuredClone(overrides.rubric), question: overrides.question, totalCriteria: overrides.rubric.criteria.length } : {}),
        ...(overrides?.deferStart ? { holdForTeacher: true } : {}),
        transcription: null,
        transcriptionPageNumbers: undefined,
        subjectTranscription: undefined,
        scientificPageClassifications: undefined,
        scientificDiagramAnalysis: null,
        studentIdentity: null,
        partialCriteria: [],
        retryDiagramCriterionId: undefined,
        completedPages: 0,
        completedCriteria: 0,
        proposal: null,
        // Old teacher decisions and suggestions must not mask the fresh result.
        reviewDraft: undefined,
        teacherQuestionsDraft: undefined,
        copyAnnotations: restoreCopyAnnotations(job.copyAnnotations, job.reviewDraft ?? [])
          .filter((annotation) => annotation.status === 'accepted' && !annotation.criterionId),
        status: 'pending',
        phase: 'preparation',
        activeCriterionId: null,
        error: null,
        updatedAt: new Date().toISOString(),
      });
      if (!overrides?.deferStart) await runRetry(settings, job.assignmentId);
    },
    async retryDiagramCriterion(jobId, criterionId, settings) {
      if (criterionRetries.has(jobId)) return;
      criterionRetries.add(jobId);
      try {
        const job = await readStoredJob(jobId);
        if (!job || job.gradingFlow !== 'scientific-diagram-direct'
          || !['needs-review', 'failed', 'reviewing'].includes(job.status)) return;
        if (!job.rubric.criteria.some(criterion => criterion.id === criterionId)
          || job.partialCriteria.some(criterion => criterion.criterionId === criterionId
            && criterion.assessmentStatus !== 'not-evaluated')) return;
        const issue = directDiagramAssignmentIssue(job.rubric, directDiagramSettings(job, settings));
        if (issue) throw new Error(issue);
        await persist({ ...job, retryDiagramCriterionId: criterionId, status: 'pending',
          phase: 'preparation', error: null, updatedAt: new Date().toISOString() });
        await runRetry(settings, job.assignmentId);
      } finally {
        criterionRetries.delete(jobId);
      }
    },
    async setAutomatic(enabled, settings, assignmentId) {
      autoEnabled = enabled;
      if (enabled) {
        if (foregroundPriority) return;
        paused = false;
        await run(settings, assignmentId);
      } else {
        paused = true;
        if (activeLoop) await activeLoop;
      }
    },
  };
}
