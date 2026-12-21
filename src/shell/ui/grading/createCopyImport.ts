import { placeAnnotationsAfterRotation, placeAnnotationsAfterPageRemoval } from '../../../correction/domain/copyAnnotationFeature.ts';
import { accumulateClockwiseRotation } from '../../../correction/domain/scientificPageOrientation.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function createCopyImport({
  workspaceRoute, copyReview, services, modelSettings, correctionQueueService, teacherWorkspace,
  teacherModels, copyPages, correctionProgress, correctionOverview, queueViewer, copyNavigator,
  queueWorkspace, annotationActions,
}: Pick<WorkspaceBindings,
  'workspaceRoute' | 'copyReview' | 'services' | 'modelSettings' | 'correctionQueueService' | 'teacherWorkspace' |
  'teacherModels' | 'copyPages' | 'correctionProgress' | 'correctionOverview' | 'queueViewer' | 'copyNavigator' |
  'queueWorkspace' | 'annotationActions'
>) {
  const { interfaceMode, setError } = workspaceRoute;
  const {
    foregroundDraft, setReviewMessage, setAnnotationInkColorPreview, setAnnotationInkColorApplied,
    annotationInkColor, annotationInkColorApplied, setFocusedEvidencePage, setStudentIdentity, setProposal,
    setReview, isFinalized, setCopyAnnotations, setTeacherQuestions, setIsFinalized, copyAnnotations,
  } = copyReview;
  const { service } = services;
  const { visionModel, analysisModel } = modelSettings;
  const { backgroundService } = correctionQueueService;
  const { isScientificDiagramAssignment, setTeacherStep, foregroundExecution } = teacherWorkspace;
  const { teacherDiagramSettings, teacherSettings } = teacherModels;
  const {
    setImages, originalImages, setManualRotationAngles, setOriginalImages, setRotationSuggestions,
    setPageClassifications, setScientificDiagramAnalysis, setScientificDiagramError, setTranscription, images,
    manualRotationAngles, setSubjectImages, setSubjectTranscription,
  } = copyPages;
  const { isAnalyzing } = correctionProgress;
  const { activeBackgroundJob } = correctionOverview;
  const { rotateQueuedCopyPage } = queueViewer;
  const { loadNextQueuedCopy } = copyNavigator;
  const { currentBackgroundJobId } = queueWorkspace;
  const { persistCopyAnnotations } = annotationActions;

  async function importFiles(files: FileList | null) {
    if (!files?.length) return;
    if (interfaceMode === 'teacher' && !foregroundDraft.ready) {
      setError('Restauration locale de la copie en cours. Réessayez après le chargement.');
      return;
    }
    setError('');
    setReviewMessage('');
    try {
      const prepared = await service.prepareFiles(files);
      if (visionModel.trim() && analysisModel.trim()) {
        void backgroundService.prewarm(isScientificDiagramAssignment ? teacherDiagramSettings : teacherSettings).catch(() => { /* The teacher can still continue and retry model setup later. */ });
      }
      setAnnotationInkColorPreview(null);
      setAnnotationInkColorApplied(annotationInkColor === 'none');
      if (annotationInkColorApplied && annotationInkColor !== 'none') {
        setImages([...originalImages, ...prepared]);
        setManualRotationAngles({});
      } else {
        setImages((current) => [...current, ...prepared]);
      }
      setOriginalImages((current) => [...current, ...structuredClone(prepared)]);
      setRotationSuggestions({});
      setPageClassifications(null);
      setScientificDiagramAnalysis(null);
      setScientificDiagramError('');
      setFocusedEvidencePage(null);
      setTranscription(null);
      setStudentIdentity(null);
      setProposal(null);
      setReview([]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Échec de préparation des fichiers en local.');
    }
  }

  async function rotateCopyPage(pageIndex: number, clockwiseDegrees: 90 | 180 | 270) {
    const original = originalImages[pageIndex] ?? images[pageIndex];
    if (!original || isAnalyzing) return;
    if (!isFinalized && activeBackgroundJob && clockwiseDegrees !== 180) {
      if (await rotateQueuedCopyPage(activeBackgroundJob, pageIndex, clockwiseDegrees)) {
        await loadNextQueuedCopy(activeBackgroundJob.id);
      }
      return;
    }
    try {
      const nextAngle = accumulateClockwiseRotation(manualRotationAngles[pageIndex] ?? 0, clockwiseDegrees);
      const rotated = nextAngle === 0 ? original : await service.rotateImage(original, nextAngle as 90 | 180 | 270);
      const workingImage = annotationInkColor !== 'none' && annotationInkColorApplied
        ? await service.eraseTeacherAnnotationColor(rotated, annotationInkColor)
        : rotated;
      setCopyAnnotations((current) => placeAnnotationsAfterRotation(current, pageIndex + 1, clockwiseDegrees));
      setImages((current) => current.map((entry, index) => index === pageIndex ? workingImage : entry));
      setManualRotationAngles((current) => ({ ...current, [pageIndex]: nextAngle }));
      setAnnotationInkColorPreview(null);
      setRotationSuggestions((current) => { const next = { ...current }; delete next[pageIndex]; return next; });
      setManualRotationAngles((current) => ({ ...current, [pageIndex]: nextAngle }));
      setRotationSuggestions((current) => { const next = { ...current }; delete next[pageIndex]; return next; });
      setScientificDiagramAnalysis(null);
      setScientificDiagramError('');
      setTranscription(null);
      setStudentIdentity(null);
      setProposal(null);
      setReview([]);
      setTeacherQuestions('');
      setIsFinalized(false);
      setTeacherStep('copy');
      setReviewMessage('Orientation modifiée depuis l’image originale. Les rotations successives ne dégradent plus la copie de travail.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'La rotation locale de cette page a échoué.');
    }
  }

  function removeCopyPage(pageIndex: number) {
    if (!currentBackgroundJobId && images.length === 1) foregroundExecution.current = undefined;
    persistCopyAnnotations(placeAnnotationsAfterPageRemoval(copyAnnotations, pageIndex + 1));
    setImages((current) => current.filter((_, index) => index !== pageIndex));
    setAnnotationInkColorPreview(null);
    setOriginalImages((current) => current.filter((_, index) => index !== pageIndex));
    setManualRotationAngles((current) => Object.fromEntries(Object.entries(current)
      .filter(([index]) => Number(index) !== pageIndex)
      .map(([index, angle]) => [Number(index) > pageIndex ? Number(index) - 1 : Number(index), angle])));
    setRotationSuggestions((current) => Object.fromEntries(Object.entries(current)
      .filter(([index]) => Number(index) !== pageIndex)
      .map(([index, suggestion]) => [Number(index) > pageIndex ? Number(index) - 1 : Number(index), suggestion])));
    setPageClassifications(null);
    setScientificDiagramAnalysis(null);
    setTranscription(null);
    setStudentIdentity(null);
    setProposal(null);
  }

  async function importSubjectFiles(files: FileList | null) {
    if (!files?.length) return;
    setError('');
    setReviewMessage('');
    try {
      const prepared = await service.prepareFiles(files);
      setSubjectImages((current) => [...current, ...prepared]);
      setSubjectTranscription(null);
      setTranscription(null);
      setProposal(null);
      setReview([]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Échec de préparation du sujet en local.');
    }
  }

  return {
    importSubjectFiles, importFiles, rotateCopyPage, removeCopyPage,
  };
}
