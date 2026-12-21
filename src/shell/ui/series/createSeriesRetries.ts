import { validateRubric } from '../../../correction/domain/rubric.ts';
import { partitionScientificRubric } from '../../../correction/domain/scientificRubricRouting.ts';
import { buildAssignmentContext } from '../../../correction/domain/assignmentContext.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function createSeriesRetries({
  workspaceRoute, teacherWorkspace, copyReview, correctionQueueService, teacherModels, queueWorkspace,
  copyNavigator, correctionOverview,
}: Pick<WorkspaceBindings,
  'workspaceRoute' | 'teacherWorkspace' | 'copyReview' | 'correctionQueueService' | 'teacherModels' |
  'queueWorkspace' | 'copyNavigator' | 'correctionOverview'
>) {
  const { setError } = workspaceRoute;
  const { assignmentProfiles, activeAssignmentId, setCopyOverviewNotice, assignmentTitle } = teacherWorkspace;
  const { annotationWrite, setReviewMessage, review, teacherQuestions, copyAnnotations } = copyReview;
  const { backgroundService } = correctionQueueService;
  const { teacherRunSettings, teacherExecution, teacherConfigurationIssue } = teacherModels;
  const {
    autoBackgroundCorrection, backgroundJobs, currentBackgroundJobId, retryDiagramCriterionAction,
    setRetryingDiagramCriterion, loadFullQueuedJob, isStartingSeriesCorrectionsRef,
    setIsStartingSeriesCorrections,
  } = queueWorkspace;
  const { loadNextQueuedCopy } = copyNavigator;
  const { currentCopyIdRef } = correctionOverview;

  async function retryQueuedCorrection(jobId: string) {
    setError('');
    try {
      const currentAssignment = assignmentProfiles.find((profile) => profile.id === activeAssignmentId);
      if (!currentAssignment) throw new Error('Le barème actuel du devoir est introuvable.');
      const currentValidation = validateRubric(currentAssignment.rubric);
      if (!currentValidation.valid) throw new Error(currentValidation.errors.join(' '));
      await annotationWrite.current;
      await backgroundService.retry(jobId, {
        ...teacherRunSettings, autoBackgroundCorrection,
      }, currentAssignment.kind === 'scientific-diagram' ? 'scientific-diagram-direct' : undefined,
      {
        rubric: backgroundJobs.find(job => job.id === jobId)?.notebookTextOnly
          ? { ...currentAssignment.rubric, criteria: partitionScientificRubric(currentAssignment.rubric).textCriteria }
          : currentAssignment.rubric,
        question: buildAssignmentContext({
          title: currentAssignment.title, description: currentAssignment.description ?? '',
          educationLevel: currentAssignment.educationLevel ?? '', question: currentAssignment.question,
        }),
      });
      if (currentBackgroundJobId === jobId) await loadNextQueuedCopy(jobId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossible de relancer la correction.');
    }
  }

  async function retryMissingDiagramCriterion(jobId: string, criterionId: string) {
    await retryDiagramCriterionAction.current(async () => {
      setRetryingDiagramCriterion({ jobId, criterionId });
      setError('');
      setReviewMessage('Relance du critère demandée.');
      try {
        await annotationWrite.current;
        await backgroundService.saveReviewDraft(jobId, review, teacherQuestions, copyAnnotations);
        await backgroundService.retryDiagramCriterion(jobId, criterionId, {
          ...teacherRunSettings,
        });
        const updated = await loadFullQueuedJob(jobId);
        if (currentCopyIdRef.current === jobId && updated?.error) {
          setReviewMessage(updated.error);
        }
      } catch (cause) {
        if (currentCopyIdRef.current === jobId) {
          setError(cause instanceof Error ? cause.message : 'Impossible de relancer ce critère.');
        }
      } finally {
        setRetryingDiagramCriterion(null);
      }
    });
  }

  async function startSeriesCorrections() {
    if (isStartingSeriesCorrectionsRef.current) return;
    const pending = backgroundJobs.filter((job) => job.assignmentId === activeAssignmentId && job.status === 'pending');
    const pendingCount = pending.length;
    if (!pendingCount) return;
    if (pending.some(job => !job.executionSnapshot) && !teacherExecution) {
      setError(teacherConfigurationIssue ?? 'Configurez votre serveur et choisissez un modèle principal pour les copies en attente.');
      return;
    }
    isStartingSeriesCorrectionsRef.current = true;
    setIsStartingSeriesCorrections(true);
    setCopyOverviewNotice('');
    setReviewMessage(`Préparation de la première copie du devoir « ${assignmentTitle} » avant la correction de ${pendingCount} copie(s)…`);
    try {
      await backgroundService.processPending({ ...teacherRunSettings, autoBackgroundCorrection: false }, activeAssignmentId, true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossible de démarrer les corrections.');
    } finally {
      isStartingSeriesCorrectionsRef.current = false;
      setIsStartingSeriesCorrections(false);
    }
  }

  return {
    startSeriesCorrections, retryQueuedCorrection, retryMissingDiagramCriterion,
  };
}
