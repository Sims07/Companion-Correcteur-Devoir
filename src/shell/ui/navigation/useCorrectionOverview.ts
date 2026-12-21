import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { restoreCopyAnnotations } from '../../../correction/domain/copyAnnotationFeature.ts';
import { toReviewedCriteria } from '../../../correction/domain/grading.ts';
import { getRubricSubcriteria, rubricEvaluationSignature, validateRubric } from '../../../correction/domain/rubric.ts';
import { partitionScientificRubric } from '../../../correction/domain/scientificRubricRouting.ts';
import type { BackgroundCorrectionJob } from '../../../correction/domain/backgroundCorrection.ts';
import { getCopyNavigation, getNewlyAvailableReviewJob } from '../../../correction/domain/backgroundCorrectionReviewNavigation.ts';
import { defaultCopyOverviewFilter, toCopyOverviewStatus } from '../../../correction/domain/copyOverview.ts';
import { directDiagramAssignmentIssue } from '../../../correction/application/directScientificDiagramCorrection.ts';
import { getRubricAuditTask, subscribeRubricAuditTask } from '../../../correction/application/rubricAuditTask.ts';
import { summarizeCriterionProgress } from '../../../correction/domain/criterionProgress.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function useCorrectionOverview({
  teacherWorkspace, workspaceRoute, teacherModels, copyReview, queueWorkspace, copyPages, correctionProgress,
  services,
}: Pick<WorkspaceBindings,
  'teacherWorkspace' | 'workspaceRoute' | 'teacherModels' | 'copyReview' | 'queueWorkspace' | 'copyPages' |
  'correctionProgress' | 'services'
>) {
  const {
    rubric, activeAssignmentId, isScientificDiagramAssignment, notebookSession, teacherStep, showAiSettings,
    copyOverviewFilterTouched, setCopyOverviewFilter,
  } = teacherWorkspace;
  const { interfaceMode, setError } = workspaceRoute;
  const { teacherConfigurationIssue, teacherDiagramSettings } = teacherModels;
  const {
    review, currentCorrectionId, studentLabel, proposal, archivedCorrectionsForActiveAssignment,
    setStudentLabel, setStudentIdentity, isFinalized, setProposal, setReview, setCopyAnnotations,
    setTeacherQuestions, setReviewMessage,
  } = copyReview;
  const { currentBackgroundJobId, backgroundJobs, loadFullQueuedJob, allBackgroundJobs } = queueWorkspace;
  const {
    images, setTranscription, setImages, setOriginalImages, setScientificDiagramAnalysis,
    setPageClassifications,
  } = copyPages;
  const { isAnalyzing } = correctionProgress;
  const { voiceNotebook } = services;

  const [networkInitialFilter, setNetworkInitialFilter] = useState<'all' | 'error'>('all');
  const validation = useMemo(() => validateRubric(rubric), [rubric]);
  const hasUntitledTeacherCriteria = rubric.criteria.some(criterion => !criterion.title.trim()
    || (criterion.title.trim() === 'Nouveau critère' && !criterion.description.trim() && !getRubricSubcriteria(criterion).length && !criterion.correctionContract));
  const teacherRubricReady = validation.valid && !hasUntitledTeacherCriteria;
  const rubricReadyForWorkspace = interfaceMode === 'teacher' ? teacherRubricReady : validation.valid;
  const rubricWorkspaceErrors = hasUntitledTeacherCriteria && interfaceMode === 'teacher' ? 'Donnez un intitulé à chaque critère.' : validation.errors.join(' ');
  const subscribeAudit = useCallback((listener: () => void) => subscribeRubricAuditTask(activeAssignmentId, listener), [activeAssignmentId]);
  const getAudit = useCallback(() => getRubricAuditTask(activeAssignmentId), [activeAssignmentId]);
  const audit = useSyncExternalStore(subscribeAudit, getAudit, getAudit);
  const auditIsRunning = audit.state === 'running' && audit.signature === rubricEvaluationSignature(rubric);
  const diagramIssue = isScientificDiagramAssignment
    ? teacherConfigurationIssue ?? directDiagramAssignmentIssue(rubric, { endpoint: teacherDiagramSettings.endpoint, analysisModel: teacherDiagramSettings.analysisModel ?? '', correctionMethod: teacherDiagramSettings.correctionMethod })
    : null;
  const criterionProgress = useMemo(() => summarizeCriterionProgress(rubric.criteria, review.map((item) => ({ criterionId: item.criterionId, points: item.teacherPoints }))), [rubric.criteria, review]);
  const reviewedTotal = criterionProgress.provisionalPoints;
  const missingReviewCount = criterionProgress.totalCount - criterionProgress.completedCount;
  const unassessedCount = review.filter((item) => item.assessmentStatus === 'not-evaluated').length;
  const currentCopyId = currentBackgroundJobId ?? currentCorrectionId ?? (images.length > 0 ? 'current-copy' : null);
  const currentCopyIdRef = useRef(currentCopyId);
  currentCopyIdRef.current = currentCopyId;
  const currentDraftNavigationItem = images.length > 0 && !currentBackgroundJobId && !currentCorrectionId
    ? {
      id: 'current-copy',
      label: studentLabel || images[0]?.fileName || 'Copie en cours',
      status: isAnalyzing ? 'Analyse en cours' as const : proposal ? 'À vérifier' as const : 'À reprendre' as const,
      score: proposal ? reviewedTotal.toLocaleString('fr-FR') + ' / ' + validation.maximumPoints.toLocaleString('fr-FR') : null,
    }
    : null;
  const copyNavigation = getCopyNavigation(activeAssignmentId, currentCopyId, backgroundJobs, archivedCorrectionsForActiveAssignment, currentDraftNavigationItem);
  const activeBackgroundJob = backgroundJobs.find((job) => job.id === currentBackgroundJobId) ?? null;
  const inNotebookSession = Boolean(voiceNotebook && notebookSession && notebookSession === activeAssignmentId);
  const fromNotebook = inNotebookSession && !isScientificDiagramAssignment;
  const writtenRubric = useMemo(() => ({ ...rubric, criteria: partitionScientificRubric(rubric).textCriteria }), [rubric]);
  const writtenOnly = activeBackgroundJob?.notebookTextOnly === true;
  const reviewRubric = writtenOnly ? writtenRubric : rubric;
  const manualPart = writtenOnly && writtenRubric.criteria.length < rubric.criteria.length;
  const finishInNotebook = Boolean(voiceNotebook && (fromNotebook || writtenOnly)
    && (manualPart || !copyNavigation.nextCopyToReview));
  const previousActiveCopyRef = useRef<{ id: string; label: string; identityKey: string } | null>(null);
  const canRetryDiagramCriteria = Boolean(activeBackgroundJob?.gradingFlow === 'scientific-diagram-direct'
    && ['failed', 'needs-review', 'reviewing'].includes(activeBackgroundJob.status)
    && rubricEvaluationSignature(activeBackgroundJob.rubric) === rubricEvaluationSignature(rubric));
  const activeIdentityKey = JSON.stringify(activeBackgroundJob?.studentIdentity ?? null);
  useEffect(() => {
    const previous = previousActiveCopyRef.current;
    if (activeBackgroundJob && previous?.id === activeBackgroundJob.id) {
      // A queued copy can be identified while its review screen is already open.
      // Preserve any manually edited field instead of overwriting the teacher.
      if (previous.label !== activeBackgroundJob.label) {
        setStudentLabel((current) => current === previous.label ? activeBackgroundJob.label : current);
      }
      if (previous.identityKey !== activeIdentityKey) {
        setStudentIdentity(activeBackgroundJob.studentIdentity ?? null);
      }
    }
    previousActiveCopyRef.current = activeBackgroundJob
      ? { id: activeBackgroundJob.id, label: activeBackgroundJob.label, identityKey: activeIdentityKey }
      : null;
  }, [activeBackgroundJob, activeIdentityKey, setStudentLabel, setStudentIdentity]);

  const newlyAvailableReviewJob = getNewlyAvailableReviewJob(activeAssignmentId, currentBackgroundJobId, proposal !== null, backgroundJobs);
  useEffect(() => {
    if (!newlyAvailableReviewJob || isFinalized || teacherStep !== 'review') return;
    let active = true;
    const applyReadyCopy = (ready: BackgroundCorrectionJob) => {
      if (!active || !ready.proposal) return;
      // Refresh only the first result. Preserve teacher edits once loaded.
      setProposal(structuredClone(ready.proposal));
      setReview(structuredClone(ready.reviewDraft ?? toReviewedCriteria(ready.proposal)));
      setCopyAnnotations(restoreCopyAnnotations(ready.copyAnnotations, ready.reviewDraft ?? []));
      setTeacherQuestions(ready.teacherQuestionsDraft ?? ready.proposal.questionsForTeacher.join('\n'));
      setTranscription(ready.transcription);
      setImages(structuredClone(ready.images));
      setOriginalImages(structuredClone(ready.originalImages));
      setScientificDiagramAnalysis(ready.scientificDiagramAnalysis ?? null);
      setPageClassifications(ready.scientificPageClassifications ?? null);
      setReviewMessage(ready.proposal.scoreIncomplete
        ? 'Correction partielle. Relancez les critères qui restent à évaluer.'
        : 'Correction prête. Examinez les propositions signalées avant validation.');
    };
    if (newlyAvailableReviewJob.imagesDeferred) {
      void loadFullQueuedJob(newlyAvailableReviewJob.id).then((full) => {
        if (full) applyReadyCopy(full);
      }).catch(() => { if (active) setError('Impossible de charger les pages de cette copie terminée.'); });
    } else {
      applyReadyCopy(newlyAvailableReviewJob);
    }
    return () => { active = false; };
  }, [newlyAvailableReviewJob, isFinalized, teacherStep, loadFullQueuedJob, setProposal, setReview, setCopyAnnotations, setTeacherQuestions, setTranscription, setImages, setOriginalImages, setScientificDiagramAnalysis, setPageClassifications, setReviewMessage, setError]);

  // A targeted retry publishes its result through the same queue even if the
  // teacher navigates away from this view while the model is running.
  useEffect(() => {
    const result = activeBackgroundJob?.proposal;
    if (!activeBackgroundJob || activeBackgroundJob.gradingFlow !== 'scientific-diagram-direct'
      || !proposal?.scoreIncomplete || !result || isFinalized
      || !['ready', 'needs-review', 'reviewing'].includes(activeBackgroundJob.status)) return;
    const newCriteria = toReviewedCriteria(result).filter(criterion => proposal.criteria.every(previous =>
      previous.criterionId !== criterion.criterionId
      || (previous.assessmentStatus === 'not-evaluated' && criterion.assessmentStatus !== 'not-evaluated')));
    if (!newCriteria.length) return;
    setProposal(structuredClone(result));
    setReview(current => [...current.filter(item => !newCriteria.some(criterion => criterion.criterionId === item.criterionId)), ...newCriteria]);
    setReviewMessage(result.scoreIncomplete
      ? 'Critère évalué. D’autres critères restent à reprendre.'
      : 'Tous les critères ont été évalués. Vérifiez la proposition avant de la valider.');
  }, [activeBackgroundJob, proposal, isFinalized, setProposal, setReview, setReviewMessage]);

  const compactReview = teacherStep === 'review' && !showAiSettings && activeBackgroundJob?.status !== 'processing';
  const reviewPosition = copyNavigation.currentPosition ?? (copyNavigation.totalCopies > 0 ? 1 : 0);
  const reviewTotalCopies = copyNavigation.totalCopies;
  useEffect(() => {
    if (copyOverviewFilterTouched) return;
    const statuses = [
      ...allBackgroundJobs.filter((job) => job.assignmentId === activeAssignmentId && job.status !== 'completed').map((job) => toCopyOverviewStatus(job.status)),
      ...archivedCorrectionsForActiveAssignment.filter((correction) => Boolean(correction.snapshot)).map(() => 'completed' as const),
      ...(images.length > 0 && !isFinalized && !currentBackgroundJobId
        ? [isAnalyzing ? 'processing' as const : proposal ? 'to-review' as const : 'to-do' as const]
        : []),
    ];
    setCopyOverviewFilter(defaultCopyOverviewFilter(statuses));
  }, [activeAssignmentId, allBackgroundJobs, archivedCorrectionsForActiveAssignment, copyOverviewFilterTouched, currentBackgroundJobId, images.length, isAnalyzing, isFinalized, proposal, setCopyOverviewFilter]);

  return {
    unassessedCount, reviewRubric, activeBackgroundJob, validation, writtenOnly, writtenRubric, manualPart,
    currentCopyId, finishInNotebook, copyNavigation, diagramIssue, teacherRubricReady,
    hasUntitledTeacherCriteria, fromNotebook, currentCopyIdRef, inNotebookSession, auditIsRunning,
    rubricReadyForWorkspace, rubricWorkspaceErrors, compactReview, setNetworkInitialFilter,
    networkInitialFilter, reviewedTotal, currentDraftNavigationItem, reviewPosition, reviewTotalCopies,
    canRetryDiagramCriteria, criterionProgress, missingReviewCount,
  };
}
