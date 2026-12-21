import { useSeriesPreparation } from '../useSeriesPreparation.ts';
import { pushAppNotification } from '../../../shared/domain/appNotifications.ts';
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { createAsyncActionGuard } from '../../../shared/domain/asyncActionGuard.ts';
import type { ImageInput } from '../../../correction/ports/aiProvider.ts';
import type { BackgroundCorrectionJob, BackgroundJobSummary } from '../../../correction/domain/backgroundCorrection.ts';
import { createQueuedCopyThumbnail } from '../../../correction/ui/queuedCopyThumbnail.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function useQueueWorkspace({
  copyPages, teacherWorkspace, workspaceRoute, correctionQueueService, teacherModels,
}: Pick<WorkspaceBindings,
  'copyPages' | 'teacherWorkspace' | 'workspaceRoute' | 'correctionQueueService' | 'teacherModels'
>) {
  const { queuedViewer, setQueuedViewer, setCopyViewerPage } = copyPages;
  const { activeAssignmentId, teacherStep, showAssignmentsHome, showAiSettings } = teacherWorkspace;
  const { interfaceMode } = workspaceRoute;
  const { backgroundService } = correctionQueueService;
  const { teacherRunSettings } = teacherModels;

  const [backgroundJobs, setBackgroundJobs] = useState<BackgroundCorrectionJob[]>([]);
  const [selectedSeriesPreviewJob, setSelectedSeriesPreviewJob] = useState<BackgroundCorrectionJob | null>(null);
  const [queuedViewerFullJob, setQueuedViewerFullJob] = useState<BackgroundCorrectionJob | null>(null);

  const [detailsThumbnailsOpen, setDetailsThumbnailsOpen] = useState(false);
  const [detailThumbnails, setDetailThumbnails] = useState<Record<string, Array<ImageInput | null>>>({});
  const previewLoadSequence = useRef(0);
  const queuedViewerLoadSequence = useRef(0);
  const queuedViewerJob = queuedViewer
    ? queuedViewerFullJob?.id === queuedViewer.jobId ? queuedViewerFullJob
      : selectedSeriesPreviewJob?.id === queuedViewer.jobId ? selectedSeriesPreviewJob
      : backgroundJobs.find((job) => job.id === queuedViewer.jobId && job.assignmentId === activeAssignmentId && !job.imagesDeferred)
    : undefined;
  const [allBackgroundJobs, setAllBackgroundJobs] = useState<BackgroundJobSummary[]>([]);
  // Track transitions only after the first snapshot: reopening the app must not
  // produce a notification for every already completed copy.
  const previousBackgroundStatuses = useRef<Map<string, string> | null>(null);
  useEffect(() => {
    const previous = previousBackgroundStatuses.current;
    const next = new Map(allBackgroundJobs.map((job) => [job.id, job.status]));
    previousBackgroundStatuses.current = next;
    if (!previous) return;
    for (const job of allBackgroundJobs) {
      const oldStatus = previous.get(job.id);
      if (!oldStatus || oldStatus === job.status) continue;
      if (job.status === 'ready' || job.status === 'needs-review' || job.status === 'failed') {
        pushAppNotification({
          title: job.status === 'failed' ? 'Correction à reprendre' : 'Copie prête à vérifier',
          message: job.label + (job.status === 'failed' ? ' · Le traitement a échoué.' : ' · La correction est disponible pour relecture.'),
          kind: job.status === 'failed' ? 'error' : job.status === 'needs-review' ? 'warning' : 'success',
          target: 'correction',
        });
      }
    }
  }, [allBackgroundJobs]);

  const [selectedSeriesPreviewId, setSelectedSeriesPreviewId] = useState<string | null>(null);
  useEffect(() => {
    // Full-size preview ownership ends with the route, not only its close button.
    previewLoadSequence.current += 1;
    queuedViewerLoadSequence.current += 1;
    setSelectedSeriesPreviewId(null);
    setSelectedSeriesPreviewJob(null);
    setQueuedViewer(null);
    setQueuedViewerFullJob(null);
    setCopyViewerPage(null);
  }, [activeAssignmentId, interfaceMode, teacherStep, showAssignmentsHome, showAiSettings, setQueuedViewer, setCopyViewerPage]);

  const [currentBackgroundJobId, setCurrentBackgroundJobId] = useState<string | null>(null);
  const [retryingDiagramCriterion, setRetryingDiagramCriterion] = useState<{ jobId: string; criterionId: string } | null>(null);
  const retryDiagramCriterionAction = useRef(createAsyncActionGuard());
  const {
    backgroundCopyLabel, setBackgroundCopyLabel, seriesPickerVersion, setSeriesPickerVersion,
    intakeAssignment, isPreparingSeriesCopies, setIsPreparingSeriesCopies,
    isStartingSeriesCorrections, setIsStartingSeriesCorrections, rotatingQueuedPage,
    setRotatingQueuedPage, isStartingSeriesCorrectionsRef, seriesGroupingMode,
    setSeriesGroupingMode, correctionSessionMode, setCorrectionSessionMode,
    backgroundCopyDetectTeacherAnnotations, setBackgroundCopyDetectTeacherAnnotations,
    autoBackgroundCorrection, setAutoBackgroundCorrection,
  } = useSeriesPreparation(activeAssignmentId);
  // The queue only needs page counts, scores and statuses until a copy is opened.
  const loadQueueOverviews = useCallback(async (assignmentId?: string) => {
    return backgroundService.listJobOverviews?.(assignmentId) ?? backgroundService.listJobs(assignmentId);
  }, [backgroundService]);
  const loadFullQueuedJob = useCallback(async (id: string): Promise<BackgroundCorrectionJob | null> => {
    return backgroundService.getJob
      ? backgroundService.getJob(id)
      : (await backgroundService.listJobs(activeAssignmentId)).find((job) => job.id === id) ?? null;
  }, [backgroundService, activeAssignmentId]);

  useEffect(() => (backgroundService.subscribeOverviews ?? backgroundService.subscribe)((jobs) => {
    setBackgroundJobs(jobs.filter((job) => job.assignmentId === activeAssignmentId));
  }), [backgroundService, activeAssignmentId]);

  const expandedDetailJobIds = backgroundJobs.filter((job) =>
    job.assignmentId === activeAssignmentId && job.status !== 'completed'
  ).map((job) => job.id).join('|');

  useEffect(() => {
    if (interfaceMode !== 'teacher' || teacherStep !== 'overview' || showAssignmentsHome) {
      setDetailsThumbnailsOpen(false);
    }
  }, [interfaceMode, teacherStep, showAssignmentsHome]);

  useEffect(() => {
    const active = detailsThumbnailsOpen && interfaceMode === 'teacher' && teacherStep === 'overview' && !showAssignmentsHome;
    if (!active) {
      setDetailThumbnails({});
      return;
    }
    let cancelled = false;
    // A collapsed list stores no thumbnails; an expanded list stores only
    // bounded previews. Fetch each source job separately and release its pages.
    void (async () => {
      for (const jobId of expandedDetailJobIds.split('|').filter(Boolean)) {
        if (cancelled) return;
        try {
          const full = await loadFullQueuedJob(jobId);
          if (!full || cancelled) continue;
          const thumbnails: Array<ImageInput | null> = [];
          for (const image of full.images) {
            thumbnails.push(await createQueuedCopyThumbnail(image));
            if (cancelled) return;
          }
          setDetailThumbnails((current) => ({ ...current, [jobId]: thumbnails }));
        } catch {
          // Page viewers still open the original, even if a thumbnail fails.
        }
      }
    })();
    return () => { cancelled = true; };
  }, [detailsThumbnailsOpen, activeAssignmentId, expandedDetailJobIds, teacherStep, interfaceMode, showAssignmentsHome, loadFullQueuedJob]);
  useEffect(() => backgroundService.subscribeSummaries((jobs) => setAllBackgroundJobs(jobs)), [backgroundService]);
  useEffect(() => {
    let active = true;
    void backgroundService.listJobSummaries().then((jobs) => { if (active) setAllBackgroundJobs(jobs); });
    return () => { active = false; };
  }, [backgroundService]);
  useEffect(() => {
    let active = true;
    if (!activeAssignmentId) { setBackgroundJobs([]); return; }
    void loadQueueOverviews(activeAssignmentId).then((jobs) => { if (active) setBackgroundJobs(jobs); });
    return () => { active = false; };
  }, [loadQueueOverviews, activeAssignmentId]);
  // Resume interrupted jobs on initialization, not whenever a model setting changes.
  const resumePendingOnMount = useEffectEvent(() => {
    if (!activeAssignmentId) return;
    let active = true;
    const settings = { ...teacherRunSettings, autoBackgroundCorrection };
    void loadQueueOverviews().then(async (jobs) => {
      if (!active || !autoBackgroundCorrection || !jobs.some((job) => job.status === 'pending' || job.status === 'processing')) return;
      if (active) await backgroundService.processPending(settings, activeAssignmentId);
    }).catch(() => { /* A later explicit retry will expose any configuration problem. */ });
    return () => { active = false; };
  });
  useEffect(() => resumePendingOnMount(), []);

  return {
    currentBackgroundJobId, backgroundJobs, loadFullQueuedJob, allBackgroundJobs, setCurrentBackgroundJobId,
    isPreparingSeriesCopies, setIsPreparingSeriesCopies, seriesGroupingMode, backgroundCopyLabel,
    backgroundCopyDetectTeacherAnnotations, autoBackgroundCorrection, intakeAssignment, setBackgroundCopyLabel,
    setSeriesPickerVersion, setBackgroundCopyDetectTeacherAnnotations, loadQueueOverviews, setBackgroundJobs,
    setDetailsThumbnailsOpen, queuedViewerLoadSequence, setQueuedViewerFullJob, selectedSeriesPreviewJob,
    selectedSeriesPreviewId, previewLoadSequence, setSelectedSeriesPreviewId, setSelectedSeriesPreviewJob,
    rotatingQueuedPage, setRotatingQueuedPage, detailsThumbnailsOpen, setDetailThumbnails,
    isStartingSeriesCorrectionsRef, setIsStartingSeriesCorrections, retryDiagramCriterionAction,
    setRetryingDiagramCriterion, setAutoBackgroundCorrection, isStartingSeriesCorrections,
    setSeriesGroupingMode, detailThumbnails, correctionSessionMode, setCorrectionSessionMode,
    seriesPickerVersion, retryingDiagramCriterion, queuedViewerJob,
  };
}
