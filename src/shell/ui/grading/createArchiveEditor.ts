import { restoreCopyAnnotations } from '../../../correction/domain/copyAnnotationFeature.ts';
import type { LocalCorrection } from '../../../correction/domain/localCorrection.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function createArchiveEditor({
  services, workspaceRoute, queueWorkspace, teacherWorkspace, copyReview, rubricImportState, copyPages,
  correctionProgress, diagnosticHistory, correctionQueueService, correctionOverview,
}: Pick<WorkspaceBindings,
  'services' | 'workspaceRoute' | 'queueWorkspace' | 'teacherWorkspace' | 'copyReview' | 'rubricImportState' |
  'copyPages' | 'correctionProgress' | 'diagnosticHistory' | 'correctionQueueService' | 'correctionOverview'
>) {
  const { archiveService } = services;
  const { setError } = workspaceRoute;
  const {
    setCurrentBackgroundJobId, currentBackgroundJobId, setBackgroundJobs, loadQueueOverviews,
  } = queueWorkspace;
  const {
    assignmentTitle, assignmentProfiles, setAssignmentProfiles, setActiveAssignmentId, setSimpleRubric,
    setClassLabel, setGradebookSelection, setAssessmentType, setAssessmentDate, setAssignmentTitle, setRubric,
    setArchivedExecution, setShowAiSettings, setTeacherStep, activeAssignmentId,
  } = teacherWorkspace;
  const {
    setStudentLabel, setStudentIdentity, setProposal, setCopyAnnotations, setReview, setShowOnlyFlagged,
    setTeacherQuestions, setDetectTeacherAnnotations, setAnnotationInkColor, setAnnotationInkColorApplied,
    setAnnotationInkColorPreview, setCurrentCorrectionId, setIsFinalized, setReviewMessage, studentLabel,
    currentCorrectionId, setArchivedCorrections,
  } = copyReview;
  const { setQuestion } = rubricImportState;
  const {
    setScientificDiagramAnalysis, setPageClassifications, setScientificDiagramError, setImages,
    setOriginalImages, setTranscription, setSubjectImages, setSubjectTranscription, setCorrectionMode,
    setHasScientificDiagrams,
  } = copyPages;
  const { setTeacherAnnotations } = correctionProgress;
  const { setCurrentTimingRecordId } = diagnosticHistory;
  const { backgroundService } = correctionQueueService;
  const { currentCopyIdRef } = correctionOverview;

  function openArchivedCorrection(correction: LocalCorrection, onLoaded?: () => void) {
    if (correction.imagesDeferred) {
      // The overview keeps only small metadata. Fetch the full saved pages
      // when the teacher explicitly opens the archived correction.
      if (!archiveService.getCorrection) {
        setError('Impossible de charger les pages de cette correction archivée.');
        return;
      }
      void archiveService.getCorrection(correction.id).then((full) => {
        if (!full?.snapshot) {
          setError('La correction archivée est introuvable sur cet appareil.');
          return;
        }
        openArchivedCorrection(full, onLoaded);
      }).catch(() => setError('Impossible de charger cette correction archivée depuis le stockage local.'));
      return;
    }
    const snapshot = correction.snapshot;
    setCurrentBackgroundJobId(null);
    if (!snapshot) return;
    const archivedTitle = snapshot.assignmentTitle || correction.assignmentTitle || assignmentTitle;
    // An archived correction's assignment id is authoritative. Matching only
    // by title can silently attach it to a different assignment with the same name.
    let matchingAssignment = correction.assignmentId
      ? assignmentProfiles.find((profile) => profile.id === correction.assignmentId)
      : assignmentProfiles.find((profile) => profile.title === archivedTitle);
    if (!matchingAssignment) {
      matchingAssignment = {
        // Preserve the assignment identity stored with the correction. Generating
        // a new id here would detach this archive (and its siblings) from the
        // current navigation list when the profile is not yet in memory.
        id: correction.assignmentId ?? `assignment-${crypto.randomUUID()}`,
        title: archivedTitle,
        rubric: snapshot.rubric,
        question: snapshot.question,
        correctionMode: snapshot.correctionMode,
        hasScientificDiagrams: snapshot.hasScientificDiagrams ?? false,
        annotationInkColor: snapshot.annotationInkColor ?? 'none',
      };
      setAssignmentProfiles((current) => [...current, matchingAssignment!]);
    }
    setActiveAssignmentId(matchingAssignment.id);
    setSimpleRubric(matchingAssignment.simpleRubric === true);
    setClassLabel(matchingAssignment.classLabel ?? '');
    setGradebookSelection(undefined);
    setAssessmentType(matchingAssignment.assessmentType);
    setAssessmentDate(matchingAssignment.assessmentDate ?? '');
    setAssignmentTitle(archivedTitle);
    setStudentLabel(correction.label);
    setStudentIdentity(snapshot.studentIdentity ?? null);
    setQuestion(snapshot.question);
    setRubric(snapshot.rubric);
    setProposal(snapshot.proposal);
    setCopyAnnotations(restoreCopyAnnotations(snapshot.copyAnnotations, snapshot.review));
    setReview(snapshot.review.map((item) => item.decision === 'pending' ? { ...item, decision: 'accepted' as const } : item));
    setScientificDiagramAnalysis(snapshot.scientificDiagramAnalysis ?? null);
    setPageClassifications(snapshot.scientificPageClassifications ?? null);
    setScientificDiagramError('');
    // A saved correction is opened for consultation: never hide its reliable
    // criteria behind the exception-only summary inherited from a prior copy.
    setShowOnlyFlagged(false);
    setTeacherQuestions(snapshot.teacherQuestions);
    setTeacherAnnotations('');
    setImages(snapshot.images);
    setOriginalImages(snapshot.originalImages ?? snapshot.images);
    setDetectTeacherAnnotations(snapshot.detectTeacherAnnotations ?? false);
    setAnnotationInkColor(snapshot.annotationInkColor ?? 'none');
    setAnnotationInkColorApplied(true);
    setAnnotationInkColorPreview(null);
    setTeacherAnnotations(snapshot.teacherAnnotations ?? '');
    setTranscription(snapshot.transcription);
    setSubjectImages(snapshot.subjectImages);
    setSubjectTranscription(snapshot.subjectTranscription);
    setCorrectionMode(snapshot.correctionMode);
    setHasScientificDiagrams(snapshot.hasScientificDiagrams ?? matchingAssignment.hasScientificDiagrams ?? false);
    setCurrentCorrectionId(correction.id);
    setArchivedExecution(snapshot.execution ? { id: correction.id, execution: snapshot.execution } : undefined);
    setCurrentTimingRecordId(snapshot.timingTraceId ?? null);
    setIsFinalized(true);
    onLoaded?.();
    setReviewMessage('Correction enregistrée ouverte en lecture et vérification locale.');
    setShowAiSettings(false);
    setTeacherStep('review');
  }

  async function renameDisplayedCopy(value: string) {
    const label = value.trim();
    if (!label) {
      setError('Le nom de la copie ne peut pas être vide.');
      return;
    }
    if (label === studentLabel.trim()) return;
    const jobId = currentBackgroundJobId;
    const correctionId = currentCorrectionId;
    const copyId = jobId ?? correctionId;
    try {
      if (jobId) {
        await backgroundService.renameJob(jobId, label);
        setBackgroundJobs(await loadQueueOverviews(activeAssignmentId));
      } else if (correctionId) {
        const updated = await archiveService.renameCorrection(correctionId, label);
        setArchivedCorrections((copies) => copies.map((copy) =>
          copy.id === correctionId ? { ...copy, label: updated.label, updatedAt: updated.updatedAt } : copy));
      }
      // Do not overwrite a different copy if navigation occurred during the async save.
      if (!copyId || currentCopyIdRef.current === copyId) setStudentLabel(label);
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? 'Nom non enregistré : ' + cause.message
        : 'Impossible d’enregistrer le nouveau nom de cette copie.');
    }
  }

  return {
    openArchivedCorrection, renameDisplayedCopy,
  };
}
