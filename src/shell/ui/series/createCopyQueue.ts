import { createBackgroundCorrection } from '../../../correction/domain/backgroundCorrection.ts';
import { buildAssignmentContext } from '../../../correction/domain/assignmentContext.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function createCopyQueue({
  teacherWorkspace, teacherModels, copyPages, correctionProgress, copyReview, correctionOverview,
  workspaceRoute, queueWorkspace, rubricImportState, correctionQueueService, copyNavigator,
}: Pick<WorkspaceBindings,
  'teacherWorkspace' | 'teacherModels' | 'copyPages' | 'correctionProgress' | 'copyReview' | 'correctionOverview' |
  'workspaceRoute' | 'queueWorkspace' | 'rubricImportState' | 'correctionQueueService' | 'copyNavigator'
>) {
  const {
    isScientificDiagramAssignment, setTeacherStep, activeAssignmentId, assignmentTitle, assignmentDescription,
    educationLevel, rubric,
  } = teacherWorkspace;
  const { teacherDiagramSettings, teacherSettings, teacherRunSettings } = teacherModels;
  const {
    images, correctionMode, subjectImages, subjectTranscription, originalImages, pageClassifications,
    scientificDiagramAnalysis, setImages, setOriginalImages, setTranscription, setScientificDiagramAnalysis,
    setPageClassifications, setScientificDiagramError,
  } = copyPages;
  const { isAnalyzing, setTeacherAnnotations } = correctionProgress;
  const {
    proposal, annotationInkColor, annotationInkColorApplied, studentLabel, detectTeacherAnnotations,
    foregroundDraft, setStudentLabel, setStudentIdentity, setDetectTeacherAnnotations, setAnnotationInkColor,
    setAnnotationInkColorApplied, setAnnotationInkColorPreview, setCopyAnnotations, setProposal, setReview,
    setTeacherQuestions, setReviewMessage,
  } = copyReview;
  const { diagramIssue, validation } = correctionOverview;
  const { setError } = workspaceRoute;
  const { backgroundJobs, autoBackgroundCorrection, loadQueueOverviews, setBackgroundJobs } = queueWorkspace;
  const { question } = rubricImportState;
  const { backgroundService } = correctionQueueService;
  const { loadNextQueuedCopy } = copyNavigator;

  async function queueCurrentCopy() {
    const activeSettings = isScientificDiagramAssignment ? teacherDiagramSettings : teacherSettings;
    const { visionModel = '', analysisModel = '', thinking: analysisThinking = false,
      correctionMethod = 'generative' } = activeSettings;
    if (!images.length || isAnalyzing || proposal) return;
    if (diagramIssue) { setError(diagramIssue); return; }
    if (!validation.valid) { setError(validation.errors.join(' ')); setTeacherStep('rubric'); return; }
    if (!isScientificDiagramAssignment && correctionMode === 'separate' && !subjectImages.length && !subjectTranscription) { setError('Importez le sujet de référence avant de mettre cette copie en file.'); return; }
    if (annotationInkColor !== 'none' && !annotationInkColorApplied) { setError('Prévisualisez puis appliquez le retrait de la couleur des annotations avant de mettre cette copie en file.'); return; }
    const now = new Date().toISOString();
    const id = `queued-copy-${crypto.randomUUID()}`;
    const label = studentLabel.trim() || images[0]?.fileName || `Copie ${backgroundJobs.length + 1}`;
    try {
      const job = createBackgroundCorrection({
        id,
        assignmentId: activeAssignmentId,
        label,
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
      });
      await backgroundService.enqueue(job, {
        ...teacherRunSettings, autoBackgroundCorrection,
      });
      // The queued job now owns these image pages durably.
      void foregroundDraft.discard().catch(() => undefined);
      setStudentLabel('');
    setStudentIdentity(null);
      setDetectTeacherAnnotations(false);
      setAnnotationInkColor('none');
      setAnnotationInkColorApplied(true);
      setAnnotationInkColorPreview(null);
      setTeacherAnnotations('');
      setCopyAnnotations([]);
      setImages([]);
      setOriginalImages([]);
      setTranscription(null);
      setScientificDiagramAnalysis(null);
      setPageClassifications(null);
      setScientificDiagramError('');
      setProposal(null);
      setReview([]);
      setTeacherQuestions('');
      setReviewMessage(autoBackgroundCorrection
        ? 'Copie ajoutée. Sa correction démarrera pendant que vous poursuivez votre vérification.'
        : 'Copie ajoutée à la liste. Lancez les corrections quand vous le souhaitez.');
      setTeacherStep('copy');
      const jobs = await loadQueueOverviews(activeAssignmentId);
      setBackgroundJobs(jobs);
      if (isScientificDiagramAssignment) await loadNextQueuedCopy(id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossible d’ajouter cette copie à la liste des copies à corriger.');
    }
  }

  return {
    queueCurrentCopy,
  };
}
