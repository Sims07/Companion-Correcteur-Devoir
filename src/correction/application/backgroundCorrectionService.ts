import { createProposal } from './backgroundProposal.ts';
import { createSubjectReadingCache } from './subjectReadingCache.ts';
import { processBackgroundCopy } from './processBackgroundCopy.ts';
import { directDiagramSettings, prepareBackgroundRetry, type RetryOverrides } from './backgroundRetry.ts';
import { placeAnnotationsAfterRotation, restoreCopyAnnotations } from '../domain/copyAnnotationFeature.ts';
import { directDiagramAssignmentIssue } from '../domain/directDiagramAssignment.ts';

import { toBackgroundJobOverview, toBackgroundJobSummary, type BackgroundCorrectionJob, type BackgroundJobSummary } from '../domain/backgroundCorrection.ts';
import type { BackgroundCorrectionRepository } from '../ports/backgroundCorrectionRepository.ts';
import type { GradingModelSettings } from '../ports/aiProvider.ts';
import type { GradingModelGateway } from '../ports/correctionWorkspace.ts';
import { resolveIdentifiedCopyLabel } from '../domain/studentIdentity.ts';
import type { ScientificDiagramAnalyzer } from '../ports/scientificDiagramAnalysis.ts';

// Abort requests that stop producing any response, without limiting slow but active
// local inference. A single page or criterion can legitimately take several minutes.
export interface BackgroundCorrectionService {
  enqueue(job: BackgroundCorrectionJob, settings: GradingModelSettings): Promise<void>;
  enqueueBatch?(jobs: AsyncIterable<BackgroundCorrectionJob>, settings: GradingModelSettings): Promise<void>;
  updateImages(jobId: string, images: BackgroundCorrectionJob['images'], rotationAngles: NonNullable<BackgroundCorrectionJob['rotationAngles']>, settings: GradingModelSettings): Promise<void>;
  listJobs(assignmentId?: string): Promise<BackgroundCorrectionJob[]>;
  listJobOverviews?(assignmentId?: string): Promise<BackgroundCorrectionJob[]>;
  getJob?(id: string): Promise<BackgroundCorrectionJob | null>;
  listJobSummaries(assignmentId?: string): Promise<BackgroundJobSummary[]>;
  pauseAndWait(): Promise<void>;
  stopAndWait(): Promise<void>;
  resume(assignmentId: string): void;
  processPending(settings: GradingModelSettings, assignmentId: string, releaseHeld?: boolean | readonly string[], signal?: AbortSignal): Promise<void>;
  subscribe(listener: (jobs: BackgroundCorrectionJob[]) => void): () => void;
  subscribeOverviews?(listener: (jobs: BackgroundCorrectionJob[]) => void): () => void;
  subscribeSummaries(listener: (jobs: BackgroundJobSummary[]) => void): () => void;
  markForReview(jobId: string): Promise<void>;
  renameJob(jobId: string, label: string): Promise<void>;
  saveReviewDraft(jobId: string, reviewDraft: BackgroundCorrectionJob['reviewDraft'], teacherQuestionsDraft: string, copyAnnotations?: BackgroundCorrectionJob['copyAnnotations']): Promise<void>;
  markCompleted(jobId: string): Promise<void>;
  remove(jobId: string): Promise<void>;
  retry(jobId: string, settings: GradingModelSettings, gradingFlow?: BackgroundCorrectionJob['gradingFlow'], overrides?: RetryOverrides): Promise<void>;
  retryDiagramCriterion(jobId: string, criterionId: string, settings: GradingModelSettings): Promise<void>;
  setAutomatic(enabled: boolean, settings: GradingModelSettings, assignmentId: string): Promise<void>;
}

export function createBackgroundCorrectionService(
  repository: BackgroundCorrectionRepository,
  workspace: GradingModelGateway,
  diagramAnalysis?: ScientificDiagramAnalyzer,
): BackgroundCorrectionService {
  let paused = false;
  let foregroundPriority = false;
  let autoEnabled = true;
  let activeLoop: Promise<void> | null = null;
  let activeLoopAssignmentId: string | null = null;
  const settingsByAssignment = new Map<string, GradingModelSettings>();
  const subjects = createSubjectReadingCache(repository);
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

  async function run(settings: GradingModelSettings, assignmentId: string): Promise<void> {
    settingsByAssignment.set(assignmentId, settings);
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
        const controller = new AbortController();
        activeRequestAbortController = controller;
        try {
          await processBackgroundCopy(job, assignmentSettings, {
            repository, workspace, diagramAnalysis, persist, subjects,
            isPaused: () => paused, requestAbortController: controller,
          });
        } finally {
          if (activeRequestAbortController === controller) activeRequestAbortController = null;
        }
      }
    })().finally(() => { activeLoop = null; activeLoopAssignmentId = null; });
    return activeLoop;
  }

  const criterionRetries = new Set<string>();

  async function runRetry(settings: GradingModelSettings, assignmentId: string) {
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

  async function pendingJob(job: BackgroundCorrectionJob, settings: GradingModelSettings): Promise<BackgroundCorrectionJob> {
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
      if (autoEnabled) void run(settings, job.assignmentId);
    },
    async enqueueBatch(jobs, settings) {
      const staged: Array<{ id: string; assignmentId: string; held: boolean }> = [];
      try {
        // A staged job cannot be picked by the running worker. Until all files
        // are prepared successfully there are no queue notifications or AI calls.
        for await (const job of jobs) {
          const pending = await pendingJob(job, settings);
          stagingIds.add(job.id);
          staged.push({ id: job.id, assignmentId: job.assignmentId, held: Boolean(job.holdForTeacher) });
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
      }
    },
    listJobs: (assignmentId) => listWithIdentifiedLabels(assignmentId),
    listJobOverviews: (assignmentId) => listOverviewJobs(assignmentId),
    getJob: (id) => readStoredJob(id),
    listJobSummaries: async (assignmentId) => (await listOverviewJobs(assignmentId)).map(toBackgroundJobSummary),
    async pauseAndWait() {
      foregroundPriority = true;
      paused = true;
      if (activeLoop) await activeLoop;
    },
    async stopAndWait() {
      paused = true;
      activeRequestAbortController?.abort();
      if (activeLoop) await activeLoop;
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
      const next = prepareBackgroundRetry(job, settings, Boolean(activeLoop), new Date().toISOString(), gradingFlow, overrides);
      if (!next) return;
      await persist(next);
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
