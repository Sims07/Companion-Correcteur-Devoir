import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function createOperationStop({
  copyReview, correctionProgress, correctionQueueService, queueWorkspace, teacherModels, teacherWorkspace,
  workspaceRoute, evaluationWorkspace,
}: Pick<WorkspaceBindings,
  'copyReview' | 'correctionProgress' | 'correctionQueueService' | 'queueWorkspace' | 'teacherModels' |
  'teacherWorkspace' | 'workspaceRoute' | 'evaluationWorkspace'
>) {
  const { batchRegradeCancellation, setReviewMessage } = copyReview;
  const {
    stoppingOperationRef, setIsStoppingOperation, activeCorrectionAbortController, isAnalyzing,
  } = correctionProgress;
  const { backgroundService } = correctionQueueService;
  const {
    autoBackgroundCorrection, allBackgroundJobs, setAutoBackgroundCorrection, isStartingSeriesCorrections,
  } = queueWorkspace;
  const { teacherRunSettings } = teacherModels;
  const { activeAssignmentId, setCopyOverviewNotice } = teacherWorkspace;
  const { setError, interfaceMode } = workspaceRoute;
  const {
    evaluationWorkspaceStep, evaluationJourney, biologyRadarOpen, pilotBusy, evaluationBiologyScenario,
  } = evaluationWorkspace;

  async function stopCurrentOperations() {
    batchRegradeCancellation.current?.abort();
    // A synchronous guard also prevents a second stop before React re-renders.
    if (stoppingOperationRef.current) return;
    stoppingOperationRef.current = true;
    setIsStoppingOperation(true);
    activeCorrectionAbortController.current?.abort();
    try {
      await backgroundService.stopAndWait();
      if (autoBackgroundCorrection && allBackgroundJobs.some((job) => job.status === 'pending' || job.status === 'processing')) {
        setAutoBackgroundCorrection(false);
        try { window.localStorage.setItem('companion-correcteur:auto-background-correction:v1', 'false'); } catch { /* Keep the current session paused even if persistence is unavailable. */ }
        await backgroundService.setAutomatic(false, { ...teacherRunSettings, autoBackgroundCorrection: false }, activeAssignmentId);
      }
      setCopyOverviewNotice('Correction arrêtée. Les copies restent enregistrées et pourront être reprises.');
      setReviewMessage('Correction arrêtée à votre demande. Vous pouvez reprendre la correction quand vous le souhaitez.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossible de terminer l’arrêt de la correction.');
    } finally {
      stoppingOperationRef.current = false;
      setIsStoppingOperation(false);
    }
  }
  const processingCopy = allBackgroundJobs.find((job) => job.assignmentId === activeAssignmentId && job.status === 'processing') ?? null;
  const preparingCopy = isStartingSeriesCorrections && !processingCopy
    ? [...allBackgroundJobs].filter((job) => job.assignmentId === activeAssignmentId && job.status === 'pending').sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0] ?? null
    : null;
  const activeQueueCopy = processingCopy ?? preparingCopy;
  // The teacher can navigate to any page while these workflows keep running.
  const hasRunningCorrections = isAnalyzing || isStartingSeriesCorrections
    || allBackgroundJobs.some((job) => job.status === 'processing');
  const showingBiologyRunMonitor = interfaceMode === 'diagnostic' && evaluationWorkspaceStep === 'configuration' &&
    evaluationJourney === 'biology' && !biologyRadarOpen && pilotBusy && evaluationBiologyScenario !== 'copies';

  return {
    hasRunningCorrections, stopCurrentOperations, activeQueueCopy, processingCopy, showingBiologyRunMonitor,
    preparingCopy,
  };
}
