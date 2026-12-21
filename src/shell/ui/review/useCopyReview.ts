import { useEffect, useMemo, useRef, useState } from 'react';
import { useScientificDiagramDraft } from '../../../shared/ui/useScientificDiagramDraft.ts';
import { useCopyAnnotationGeneration } from '../../../correction/ui/components/useCopyAnnotationGeneration.ts';
import { annotationEndpointIsLocal } from '../../../correction/domain/copyAnnotationSuggestions.ts';
import type { CopyAnnotationEdit } from '../../../correction/ui/components/CopyAnnotationPanel.tsx';
import {
  COPY_ANNOTATIONS_SETTING_KEY, parseCopyAnnotationsEnabled, restoreCopyAnnotations, type CopyAnnotation,
} from '../../../correction/domain/copyAnnotationFeature.ts';
import { createAsyncActionGuard } from '../../../shared/domain/asyncActionGuard.ts';
import type { GradingProposal, ReviewedCriterion } from '../../../correction/domain/grading.ts';
import type { ImageInput } from '../../../correction/ports/aiProvider.ts';
import type { LocalCorrection } from '../../../correction/domain/localCorrection.ts';
import type { StudentIdentity } from '../../../correction/domain/studentIdentity.ts';
import type { TeacherAnnotationInkColor } from '../../../correction/domain/teacherAnnotationColor.ts';
import { getArchivedCorrectionsForAssignment } from '../../../correction/domain/assignmentOverview.ts';
import type { AssignmentDraft } from '../workspaceTypes.ts';
import { useLaboratoryInput } from '../laboratory/useLaboratoryInput.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function useCopyReview({
  workspaceRoute, correctionProgress, teacherWorkspace, copyPages, teacherModels, modelSettings,
  queueWorkspace,
}: Pick<WorkspaceBindings,
  'workspaceRoute' | 'correctionProgress' | 'teacherWorkspace' | 'copyPages' | 'teacherModels' | 'modelSettings' |
  'queueWorkspace'
>) {
  const { inLaboratory, setError, interfaceMode } = workspaceRoute;
  const {
    criterionStatuses, isAnalyzing, analysisStage, initialDocumentTitle, teacherAnnotations,
    setTeacherAnnotations,
  } = correctionProgress;
  const {
    rubric, assignmentProfiles, activeAssignmentId, isScientificDiagramAssignment, foregroundExecution,
    assignmentDrafts, setTeacherStep,
  } = teacherWorkspace;
  const {
    teacherImages, images, originalImages, transcription, subjectImages, subjectTranscription,
    scientificDiagramAnalysis, pageClassifications, manualRotationAngles, setImages, setOriginalImages,
    setTranscription, setSubjectImages, setSubjectTranscription, setScientificDiagramAnalysis,
    setPageClassifications, setManualRotationAngles,
  } = copyPages;
  const {
    teacherDiagramSettings, teacherSettings, teacherConnection, teacherVisionModel, teacherGenerationModel,
  } = teacherModels;
  const {
    endpoint, visionModel, generativeModel, apiCompatible, apiKey, diagnosticThinking, omitReasoningParameter,
  } = modelSettings;
  const { currentBackgroundJobId } = queueWorkspace;

  const [proposal, setProposal] = useLaboratoryInput<GradingProposal | null>(inLaboratory, null, null);
  useEffect(() => {
    const completed = Object.values(criterionStatuses).filter((status) => status === 'completed').length;
    document.title = isAnalyzing ? analysisStage === 'grading' ? `(${completed}/${rubric.criteria.length}) Correction…` : 'Correction en cours…' : proposal ? '✓ Correction prête' : initialDocumentTitle.current;
  }, [isAnalyzing, analysisStage, criterionStatuses, rubric.criteria.length, proposal, initialDocumentTitle]);
  useEffect(() => () => { document.title = initialDocumentTitle.current; }, [initialDocumentTitle]);
  const [studentLabel, setStudentLabel] = useLaboratoryInput(inLaboratory, '', '');
  const [studentIdentity, setStudentIdentity] = useLaboratoryInput<StudentIdentity | null>(inLaboratory, null, null);
  const [detectTeacherAnnotations, setDetectTeacherAnnotations] = useLaboratoryInput(inLaboratory, false, false);
  const [annotationInkColor, setAnnotationInkColor] = useLaboratoryInput<TeacherAnnotationInkColor>(inLaboratory, 'none', 'none');
  const [annotationInkColorPreview, setAnnotationInkColorPreview] = useLaboratoryInput<ImageInput | null>(inLaboratory, null, null);
  const [annotationInkColorApplied, setAnnotationInkColorApplied] = useLaboratoryInput(inLaboratory, true, true);
  const [annotationInkColorBusy, setAnnotationInkColorBusy] = useState(false);
  const [currentCorrectionId, setCurrentCorrectionId, teacherCorrectionId] = useLaboratoryInput<string | null>(inLaboratory, null, null);
  const finalizeReviewAction = useRef(createAsyncActionGuard());
  const [archivedCorrections, setArchivedCorrections] = useState<LocalCorrection[]>([]);
  const [regradingCorrectionId, setRegradingCorrectionId] = useState<string | null>(null);
  const [assignmentInstructionDraft, setAssignmentInstructionDraft] = useState<{ assignmentId: string; value: string; error?: string }>();
  const batchRegradeCancellation = useRef<AbortController | null>(null);
  const archivedCorrectionsForActiveAssignment = useMemo(
    () => getArchivedCorrectionsForAssignment(assignmentProfiles, archivedCorrections, activeAssignmentId),
    [assignmentProfiles, archivedCorrections, activeAssignmentId],
  );
  const [review, setReview] = useLaboratoryInput<ReviewedCriterion[]>(inLaboratory, [], []);
  // Teacher-controlled feature flag, independent of model configurations and profiles.
  // Never enable for existing browsers unless the teacher explicitly opts in.
  const [copyAnnotationsEnabled, setCopyAnnotationsEnabled] = useState(() => {
    try { return parseCopyAnnotationsEnabled(window.localStorage.getItem(COPY_ANNOTATIONS_SETTING_KEY)); }
    catch { return false; }
  });
  const [copyAnnotations, setCopyAnnotations] = useLaboratoryInput<CopyAnnotation[]>(inLaboratory, [], []);
  const annotationGeneration = useCopyAnnotationGeneration(teacherImages);
  const annotationLab = useCopyAnnotationGeneration('copy-annotation-lab');
  const [annotationLabResult, setAnnotationLabResult] = useState<{ preview: string; annotations: CopyAnnotation[] } | null>(null);
  const copyReasoning = isScientificDiagramAssignment ? teacherDiagramSettings : teacherSettings;
  const teacherAnnotationModelSettings = { ...teacherConnection, model: teacherVisionModel || teacherGenerationModel,
    thinking: copyReasoning.thinking, thinkingLevel: copyReasoning.thinkingLevel, omitReasoningParameter: copyReasoning.omitReasoningParameter };
  const annotationModelSettings = { endpoint, model: visionModel.trim() || generativeModel.trim(), apiCompatible, apiKey,
    thinking: diagnosticThinking.thinking, thinkingLevel: diagnosticThinking.thinkingLevel, omitReasoningParameter };
  const annotationGenerationIssue = !annotationEndpointIsLocal(teacherAnnotationModelSettings.endpoint)
    ? 'Configurez une adresse IA sur cet ordinateur ou sur votre réseau privé.'
    : !teacherAnnotationModelSettings.model ? 'Sélectionnez un modèle de vision génératif dans les réglages IA.' : '';
  const [copyAnnotationEdit, setCopyAnnotationEdit] = useState<CopyAnnotationEdit | null>(null);
  const [copyAnnotationListOpen, setCopyAnnotationListOpen] = useState(false);
  const annotationWrite = useRef<Promise<void>>(Promise.resolve());
  const annotationWriteStatus = useRef(new Map<string, { failed: boolean }>());
  useEffect(() => {
    try { window.localStorage.setItem(COPY_ANNOTATIONS_SETTING_KEY, String(copyAnnotationsEnabled)); }
    catch { /* Available for the current session even if storage is full. */ }
  }, [copyAnnotationsEnabled]);
  useEffect(() => { setCopyAnnotationEdit(null); setCopyAnnotationListOpen(false); }, [activeAssignmentId, currentBackgroundJobId, teacherCorrectionId, teacherImages]);
  const [showOnlyFlagged, setShowOnlyFlagged] = useState(true);
  const [reviewOverride, setReviewOverride] = useState<{ copyId: string | null; advance: boolean } | null>(null);
  const [focusedEvidencePage, setFocusedEvidencePage] = useState<number | null>(null);
  const [teacherQuestions, setTeacherQuestions] = useLaboratoryInput(inLaboratory, '', '');
  const [reviewMessage, setReviewMessage] = useLaboratoryInput(inLaboratory, '', '');
  const [isFinalized, setIsFinalized] = useLaboratoryInput(inLaboratory, false, false);
  // Unlike queued copies, an individual foreground copy used to live only in
  // React memory. Keep it in the same private IndexedDB draft store as the lab.
  // The key is assignment-scoped so opening another devoir cannot lose it.
  const foregroundDraftSnapshot = useMemo<AssignmentDraft>(() => ({
    executionSnapshot: currentBackgroundJobId || isFinalized ? undefined : foregroundExecution.current,
    images: currentBackgroundJobId || isFinalized ? [] : images,
    originalImages: currentBackgroundJobId || isFinalized ? [] : originalImages,
    transcription: currentBackgroundJobId || isFinalized ? null : transcription,
    subjectImages: currentBackgroundJobId || isFinalized ? [] : subjectImages,
    subjectTranscription: currentBackgroundJobId || isFinalized ? null : subjectTranscription,
    proposal: currentBackgroundJobId || isFinalized ? null : proposal,
    review: currentBackgroundJobId || isFinalized ? [] : review,
    copyAnnotations: currentBackgroundJobId || isFinalized ? [] : copyAnnotations,
    teacherQuestions, studentLabel, studentIdentity,
    currentCorrectionId: currentBackgroundJobId || isFinalized ? null : currentCorrectionId,
    isFinalized: false, reviewMessage, detectTeacherAnnotations, teacherAnnotations,
    scientificDiagramAnalysis: currentBackgroundJobId || isFinalized ? null : scientificDiagramAnalysis,
    scientificPageClassifications: currentBackgroundJobId || isFinalized ? null : pageClassifications,
    manualRotationAngles, annotationInkColor, annotationInkColorApplied,
  }), [currentBackgroundJobId, isFinalized, foregroundExecution, images, originalImages, transcription, subjectImages, subjectTranscription, proposal, review, copyAnnotations, teacherQuestions, studentLabel, studentIdentity, currentCorrectionId, reviewMessage, detectTeacherAnnotations, teacherAnnotations, scientificDiagramAnalysis, pageClassifications, manualRotationAngles, annotationInkColor, annotationInkColorApplied]);
  const foregroundDraft = useScientificDiagramDraft(
    `foreground-correction:${activeAssignmentId}`, foregroundDraftSnapshot, saved => {
      // Do not replace a copy already opened from the queue or the current
      // session, especially while changing assignments.
      if ((!saved.images.length && !saved.subjectImages?.length && !saved.subjectTranscription) || currentBackgroundJobId || currentCorrectionId ||
          isFinalized || images.length || assignmentDrafts[activeAssignmentId]?.images.length) return;
      foregroundExecution.current = saved.executionSnapshot;
      setImages(saved.images);
      setOriginalImages(saved.originalImages?.length ? saved.originalImages : saved.images);
      setTranscription(saved.transcription ?? null);
      setSubjectImages(saved.subjectImages ?? []);
      setSubjectTranscription(saved.subjectTranscription ?? null);
      setProposal(saved.proposal ?? null);
      setReview(saved.review ?? []);
      setCopyAnnotations(restoreCopyAnnotations(saved.copyAnnotations, saved.review ?? []));
      setTeacherQuestions(saved.teacherQuestions ?? '');
      setStudentLabel(saved.studentLabel ?? '');
      setStudentIdentity(saved.studentIdentity ?? null);
      setDetectTeacherAnnotations(saved.detectTeacherAnnotations ?? false);
      setTeacherAnnotations(saved.teacherAnnotations ?? '');
      setScientificDiagramAnalysis(saved.scientificDiagramAnalysis ?? null);
      setPageClassifications(saved.scientificPageClassifications ?? null);
      setManualRotationAngles(saved.manualRotationAngles ?? {});
      setAnnotationInkColor(saved.annotationInkColor ?? 'none');
      setAnnotationInkColorApplied(saved.annotationInkColorApplied ?? true);
      setReviewMessage('Copie retrouvée dans le stockage local. Vous pouvez reprendre ou relancer la correction.');
      setError('');
      setTeacherStep('overview');
    },
    Boolean(activeAssignmentId) && interfaceMode === 'teacher' && !currentBackgroundJobId && !isFinalized,
  );

  return {
    copyAnnotations, setCopyAnnotations, isFinalized, currentCorrectionId, annotationWriteStatus,
    annotationWrite, review, teacherQuestions, archivedCorrections, setArchivedCorrections,
    annotationGeneration, teacherAnnotationModelSettings, setCopyAnnotationListOpen, annotationLab,
    annotationModelSettings, setAnnotationLabResult, setCopyAnnotationEdit, copyAnnotationEdit, studentLabel,
    proposal, archivedCorrectionsForActiveAssignment, setStudentLabel, setStudentIdentity, setProposal,
    setReview, setTeacherQuestions, setReviewMessage, showOnlyFlagged, setShowOnlyFlagged, foregroundDraft,
    setAnnotationInkColorPreview, setAnnotationInkColorApplied, annotationInkColor, annotationInkColorApplied,
    setFocusedEvidencePage, setIsFinalized, detectTeacherAnnotations, finalizeReviewAction, setReviewOverride,
    studentIdentity, setCurrentCorrectionId, reviewMessage, setDetectTeacherAnnotations, setAnnotationInkColor,
    teacherCorrectionId, setAssignmentInstructionDraft, assignmentInstructionDraft, regradingCorrectionId,
    batchRegradeCancellation, setRegradingCorrectionId, annotationLabResult, annotationInkColorPreview,
    annotationInkColorBusy, setAnnotationInkColorBusy, focusedEvidencePage, copyAnnotationsEnabled,
    copyAnnotationListOpen, setCopyAnnotationsEnabled, annotationGenerationIssue, reviewOverride,
  };
}
