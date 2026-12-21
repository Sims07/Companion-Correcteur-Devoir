import { restoreCopyAnnotations } from '../../../correction/domain/copyAnnotationFeature.ts';
import { toReviewedCriteria } from '../../../correction/domain/grading.ts';
import { createBackgroundCorrection, type BackgroundCorrectionJob } from '../../../correction/domain/backgroundCorrection.ts';
import { buildAssignmentContext } from '../../../correction/domain/assignmentContext.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function createCopyNavigation({
  correctionProgress, copyReview, queueWorkspace, correctionOverview, teacherWorkspace,
  correctionQueueService, diagnosticHistory, copyPages, workspaceRoute, teacherModels, copyRelease,
  rubricImportState, evaluationWorkspace, archiveEditor,
}: Pick<WorkspaceBindings,
  'correctionProgress' | 'copyReview' | 'queueWorkspace' | 'correctionOverview' | 'teacherWorkspace' |
  'correctionQueueService' | 'diagnosticHistory' | 'copyPages' | 'workspaceRoute' | 'teacherModels' |
  'copyRelease' | 'rubricImportState' | 'evaluationWorkspace' | 'archiveEditor'
>) {
  const { isAnalyzing, setIsAnalyzing, setTeacherAnnotations } = correctionProgress;
  const {
    setReviewMessage, annotationWrite, setStudentLabel, setStudentIdentity, setDetectTeacherAnnotations,
    setAnnotationInkColor, setAnnotationInkColorApplied, setAnnotationInkColorPreview, setProposal,
    setCopyAnnotations, setReview, setTeacherQuestions, setShowOnlyFlagged, setCurrentCorrectionId,
    setIsFinalized, isFinalized, currentCorrectionId, annotationWriteStatus, review, teacherQuestions,
    copyAnnotations, studentLabel, proposal, studentIdentity, detectTeacherAnnotations, annotationInkColor,
    annotationInkColorApplied, foregroundDraft,
  } = copyReview;
  const {
    loadFullQueuedJob, setBackgroundJobs, loadQueueOverviews, setCurrentBackgroundJobId, backgroundJobs,
    currentBackgroundJobId, autoBackgroundCorrection,
  } = queueWorkspace;
  const { copyNavigation, currentCopyIdRef, validation, currentCopyId } = correctionOverview;
  const {
    activeAssignmentId, setTeacherStep, isScientificDiagramAssignment, foregroundExecution, assignmentTitle,
    assignmentDescription, educationLevel, rubric,
  } = teacherWorkspace;
  const { backgroundService } = correctionQueueService;
  const { setStreamedOutput, setCurrentTimingRecordId } = diagnosticHistory;
  const {
    setImages, setOriginalImages, setSubjectImages, setSubjectTranscription, setCorrectionMode,
    setTranscription, setScientificDiagramAnalysis, setPageClassifications, setScientificDiagramError, images,
    correctionMode, originalImages, subjectImages, subjectTranscription, pageClassifications,
    scientificDiagramAnalysis, transcription,
  } = copyPages;
  const { setError } = workspaceRoute;
  const { teacherDiagramSettings, teacherSettings, teacherExecution, teacherRunSettings } = teacherModels;
  const { restoreCurrentAssignmentSettings } = copyRelease;
  const { question } = rubricImportState;
  const { setDiagnosticRuns } = evaluationWorkspace;
  const { openArchivedCorrection } = archiveEditor;

  async function loadNextQueuedCopy(jobId?: string) {
    // A background job keeps running independently; navigating to another queued
    // or processing copy must not be blocked by the foreground copy's analysis flag.
    if (isAnalyzing && !jobId) { setReviewMessage('Attendez la fin du traitement avant de changer de copie.'); return; }

    await annotationWrite.current;
    const requestedJob = jobId
      ? await loadFullQueuedJob(jobId)
      : copyNavigation.nextCopyToReview?.job ?? null;
    if (requestedJob && requestedJob.assignmentId !== activeAssignmentId) {
      setReviewMessage('Cette copie appartient à un autre devoir.');
      return;
    }
    if (!requestedJob) {
      setReviewMessage('Aucune autre copie à vérifier pour le moment. Les autres corrections se poursuivent.');
      return;
    }

    // Complete persistence work before publishing the new active copy. Otherwise
    // the header/rail can briefly point at a job while its queue snapshot is stale,
    // allowing a fast second navigation to resolve against the previous copy.
    const canBeMarkedForReview = Boolean(requestedJob.proposal) &&
      ['ready', 'needs-review', 'reviewing'].includes(requestedJob.status);
    if (canBeMarkedForReview) {
      await backgroundService.markForReview(requestedJob.id);
    }
    const next = await loadFullQueuedJob(requestedJob.id);
    if (!next || next.assignmentId !== activeAssignmentId) {
      setReviewMessage('Cette copie n’est plus disponible. Actualisez le suivi avant de poursuivre.');
      return;
    }
    const canReview = Boolean(next.proposal) && (['ready', 'needs-review', 'reviewing'].includes(next.status)
      || (next.status === 'failed' && next.gradingFlow === 'scientific-diagram-direct'));

    // Publish the refreshed queue and selected copy together after all async work.
    setBackgroundJobs(await loadQueueOverviews(activeAssignmentId));
    setCurrentBackgroundJobId(next.id);
    // The foreground analysis flag belongs to the previously displayed copy.
    // A selected background job has its own persisted status/phase and must
    // keep navigation available even while that job is processing in the queue.
    setIsAnalyzing(false);
    setStreamedOutput('');
    setCurrentTimingRecordId(null);
    setStudentLabel(next.label);
    setStudentIdentity(next.studentIdentity ?? null);
    setDetectTeacherAnnotations(next.detectTeacherAnnotations);
    setAnnotationInkColor(next.annotationInkColor);
    setAnnotationInkColorApplied(next.annotationInkColorApplied);
    setAnnotationInkColorPreview(null);
    setTeacherAnnotations('');
    setImages(structuredClone(next.images));
    setOriginalImages(structuredClone(next.originalImages));
    setSubjectImages(structuredClone(next.subjectImages));
    setSubjectTranscription(next.subjectTranscription ?? null);
    setCorrectionMode(next.correctionMode);
    setTranscription(next.transcription);
    setScientificDiagramAnalysis(next.scientificDiagramAnalysis ?? null);
    setPageClassifications(next.scientificPageClassifications ?? null);
    setScientificDiagramError('');
    setProposal(canReview && next.proposal ? structuredClone(next.proposal) : null);
    setCopyAnnotations(restoreCopyAnnotations(next.copyAnnotations, next.reviewDraft ?? []));
    setReview(canReview && next.proposal ? structuredClone(next.reviewDraft ?? toReviewedCriteria(next.proposal)) : []);
    setTeacherQuestions(canReview && next.proposal ? next.teacherQuestionsDraft ?? next.proposal.questionsForTeacher.join('\\n') : '');
    setShowOnlyFlagged(true);
    setReviewMessage(canReview ? next.proposal?.scoreIncomplete ? 'Correction partielle. Relancez les critères qui restent à évaluer.'
      : 'Correction prête. Examinez les propositions signalées avant validation.'
      : next.status === 'pending' ? 'Cette copie attend sa correction. Aucune note n’a encore été attribuée.'
      : next.status === 'processing' ? 'La lecture et l’évaluation de cette copie sont en cours.'
      : 'Cette copie nécessite une vérification ou une relance. Les éléments déjà traités sont conservés.');
    setError(next.status === 'failed' || (canReview && next.proposal?.scoreIncomplete) ? '' : next.error ?? '');
    setCurrentCorrectionId(null);
    setIsFinalized(false);
    setTeacherStep(canReview || ['processing', 'pending', 'failed'].includes(next.status) ? 'review' : 'copy');
  }

  async function startNextCopy(options: { forceNew?: boolean; stayInOverview?: boolean } = {}) {
    const activeSettings = isScientificDiagramAssignment ? teacherDiagramSettings : teacherSettings;
    const { visionModel = '', analysisModel = '', thinking: analysisThinking = false,
      correctionMethod = 'generative' } = activeSettings;
    if (isAnalyzing) return false;
    if (isFinalized && currentCorrectionId && annotationWriteStatus.current.has(currentCorrectionId)) {
      await annotationWrite.current;
      if (currentCopyIdRef.current !== currentCorrectionId || annotationWriteStatus.current.has(currentCorrectionId)) return false;
    }
    restoreCurrentAssignmentSettings();
    const forceNew = options.forceNew ?? false;
    const readyExists = !forceNew && backgroundJobs.some((job) => job.assignmentId === activeAssignmentId && (job.status === 'ready' || (job.status === 'reviewing' && Boolean(job.proposal))) && job.id !== currentBackgroundJobId);
    if (readyExists) { await loadNextQueuedCopy(); return true; }

    if (currentBackgroundJobId && !isFinalized) {
      try {
        await annotationWrite.current;
        await backgroundService.saveReviewDraft(currentBackgroundJobId, structuredClone(review), teacherQuestions, copyAnnotations);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Impossible de sauvegarder votre vérification avant de passer à la copie suivante.');
        return false;
      }
    }

    // A foreground copy may not have been queued yet. Persist it before resetting
    // the editor so "Ajouter une copie" cannot discard pages or teacher revisions.
    if (!currentBackgroundJobId && images.length > 0 && !isFinalized) {
      if (!validation.valid) {
        setError('Vérifiez le barème avant de sauvegarder cette copie dans le suivi.');
        return false;
      }
      try {
        const now = new Date().toISOString();
        const id = `queued-copy-${crypto.randomUUID()}`;
        const label = studentLabel.trim() || images[0]?.fileName || `Copie ${backgroundJobs.length + 1}`;
        const savedProposal = proposal ? structuredClone(proposal) : null;
        const savedCriteria = savedProposal?.criteria ?? [];
        const savedJob: BackgroundCorrectionJob = {
          ...createBackgroundCorrection({
            executionSnapshot: foregroundExecution.current || teacherExecution,
            id,
            assignmentId: activeAssignmentId,
            label,
            studentIdentity,
            question: buildAssignmentContext({ title: assignmentTitle, description: assignmentDescription, educationLevel, question }),
            rubric: structuredClone(rubric),
            correctionMode,
            ...(isScientificDiagramAssignment ? { gradingFlow: 'scientific-diagram-direct' as const } : {}),
            images: structuredClone(images),
            originalImages: structuredClone(originalImages),
            subjectImages: structuredClone(subjectImages),
            ...(subjectTranscription ? { subjectTranscription } : {}),
            scientificPageClassifications: pageClassifications ?? undefined,
            scientificDiagramAnalysis,
            detectTeacherAnnotations,
            annotationInkColor,
            annotationInkColorApplied,
            visionModel,
            analysisModel,
            thinking: analysisThinking,
            correctionMethod,
            createdAt: now,
            updatedAt: now,
          }),
          status: savedProposal ? (savedCriteria.length === rubric.criteria.length ? 'ready' : 'needs-review') : 'pending',
          phase: savedProposal ? 'complete' : 'preparation',
          completedPages: transcription ? images.length : 0,
          completedCriteria: savedCriteria.length,
          totalCriteria: rubric.criteria.length,
          transcription,
          partialCriteria: savedCriteria,
          proposal: savedProposal,
          reviewDraft: structuredClone(review),
          copyAnnotations: structuredClone(copyAnnotations),
          teacherQuestionsDraft: teacherQuestions,
          error: null,
          updatedAt: now,
        };
        await backgroundService.enqueue(savedJob, {
          ...teacherRunSettings, autoBackgroundCorrection,
        });
        void foregroundDraft.discard().catch(() => undefined);
        setBackgroundJobs(await loadQueueOverviews(activeAssignmentId));
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Impossible de sauvegarder la copie avant de passer à la suivante.');
        return false;
      }
    }

    setCurrentBackgroundJobId(null);
    setStudentLabel('');
    setStudentIdentity(null);
    setCopyAnnotations([]);
    foregroundExecution.current = undefined;
    setImages([]);
    setOriginalImages([]);
    setDetectTeacherAnnotations(false);
    setAnnotationInkColor('none');
    setAnnotationInkColorApplied(true);
    setAnnotationInkColorPreview(null);
    setTeacherAnnotations('');
    setTranscription(null);
    setScientificDiagramAnalysis(null);
    setPageClassifications(null);
    setScientificDiagramError('');
    setProposal(null);
    setShowOnlyFlagged(true);
    setReview([]);
    setTeacherQuestions('');
    setReviewMessage('');
    setError('');
    setIsFinalized(false);
    setCurrentCorrectionId(null);
    setCurrentTimingRecordId(null);
    setDiagnosticRuns([]);
    setStreamedOutput('');
    setTeacherStep(options.stayInOverview ? 'overview' : 'copy');
    return true;
  }

  async function openCopyNavigationItem(copyId: string) {
    const target = copyNavigation.copies.find((copy) => copy.id === copyId);
    if (!target) {
      setReviewMessage('Cette copie n’est plus disponible dans ce devoir. Actualisez la liste avant de réessayer.');
      return;
    }
    if (target.id === currentCopyId) return;

    // Preserve an unregistered foreground copy in the local queue before switching away.
    if (currentCopyId === 'current-copy' && images.length > 0 && !currentBackgroundJobId && !currentCorrectionId) {
      // startNextCopy only succeeds once enqueue has persisted the foreground copy.
      // Checking all original pages in the queue would reload them unnecessarily.
      if (!await startNextCopy({ forceNew: true })) {
        setReviewMessage('La copie courante n’a pas pu être sauvegardée. Vérifiez le barème et le stockage local avant de changer de copie.');
        return;
      }
    }

    if (target.kind === 'job') {
      await loadNextQueuedCopy(target.id);
      return;
    }
    if (target.kind === 'correction' && target.correction) {
      openArchivedCorrection(target.correction);
      return;
    }
    setReviewMessage('La copie courante est déjà affichée.');
  }

  return {
    loadNextQueuedCopy, startNextCopy, openCopyNavigationItem,
  };
}
