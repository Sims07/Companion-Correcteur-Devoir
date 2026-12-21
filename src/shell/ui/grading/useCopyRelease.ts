import { useEffect, useEffectEvent, useRef } from 'react';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function useCopyRelease({
  queueWorkspace, copyReview, copyPages, correctionProgress, teacherWorkspace, diagnosticHistory,
  rubricImportState, workspaceRoute,
}: Pick<WorkspaceBindings,
  'queueWorkspace' | 'copyReview' | 'copyPages' | 'correctionProgress' | 'teacherWorkspace' | 'diagnosticHistory' |
  'rubricImportState' | 'workspaceRoute'
>) {
  const { setCurrentBackgroundJobId } = queueWorkspace;
  const {
    setCurrentCorrectionId, setIsFinalized, setStudentLabel, setStudentIdentity, setCopyAnnotations,
    setAnnotationInkColorPreview, setProposal, setReview, setTeacherQuestions, isFinalized,
    currentCorrectionId, annotationWriteStatus, teacherCorrectionId, annotationGeneration, annotationWrite,
  } = copyReview;
  const {
    setImages, setOriginalImages, setRotationSuggestions, setManualRotationAngles, setTranscription,
    setScientificDiagramAnalysis, setPageClassifications, setCorrectionMode, setHasScientificDiagrams,
    setSubjectImages, setSubjectTranscription,
  } = copyPages;
  const { setTeacherAnnotations, isAnalyzing } = correctionProgress;
  const {
    setArchivedExecution, assignmentProfiles, activeAssignmentId, setRubric, setAssignmentKind,
    setAssignmentTitle, setAssignmentDescription, setEducationLevel, showAiSettings, showAssignmentsHome,
    teacherStep,
  } = teacherWorkspace;
  const { setCurrentTimingRecordId } = diagnosticHistory;
  const { setQuestion } = rubricImportState;
  const { interfaceMode } = workspaceRoute;

  // Keep only the live assignment reference, never a student's pages or an archive's subject.
  const { subjectImages, subjectTranscription, correctionMode } = copyPages;
  const { currentBackgroundJobId } = queueWorkspace;
  const reference = useRef<{ id: string; mode: typeof correctionMode; pages: typeof subjectImages; text: typeof subjectTranscription } | null>(null);
  useEffect(() => {
    if (reference.current?.id !== activeAssignmentId) reference.current = null;
    if (interfaceMode === 'teacher' && !currentBackgroundJobId && !isFinalized) {
      reference.current = { id: activeAssignmentId, mode: correctionMode, pages: subjectImages, text: subjectTranscription };
    }
  }, [activeAssignmentId, correctionMode, currentBackgroundJobId, interfaceMode, isFinalized, subjectImages, subjectTranscription]);

  /** Return from historical review to the actual, editable assignment settings. */
  // These are view-owned pages, not the canonical IndexedDB archive / queue.
  // Never call this for an unsaved foreground copy.
  function releaseStoredCopyEditor() {
    const saved = reference.current;
    if (saved && saved.id === activeAssignmentId) {
      setSubjectImages(saved.pages);
      setSubjectTranscription(saved.text);
      setCorrectionMode(saved.mode);
    } else if (isFinalized) {
      setSubjectImages([]);
      setSubjectTranscription(null);
    }
    setCurrentBackgroundJobId(null);
    setCurrentCorrectionId(null);
    setIsFinalized(false);
    setStudentLabel('');
    setStudentIdentity(null);
    setCopyAnnotations([]);
    setImages([]);
    setOriginalImages([]);
    setRotationSuggestions({});
    setManualRotationAngles({});
    setAnnotationInkColorPreview(null);
    setProposal(null);
    setReview([]);
    setTeacherQuestions('');
    setTranscription(null);
    setScientificDiagramAnalysis(null);
    setPageClassifications(null);
    setTeacherAnnotations('');
    setArchivedExecution(undefined);
    setCurrentTimingRecordId(null);
  }

  function restoreCurrentAssignmentSettings() {
    if (!isFinalized || !currentCorrectionId || annotationWriteStatus.current.has(currentCorrectionId)) return;
    const profile = assignmentProfiles.find((item) => item.id === activeAssignmentId);
    if (!profile) return;
    setRubric(profile.rubric);
    setQuestion(profile.question);
    setCorrectionMode(profile.correctionMode);
    setAssignmentKind(profile.kind ?? 'standard');
    setHasScientificDiagrams(profile.hasScientificDiagrams ?? false);
    setAssignmentTitle(profile.title);
    setAssignmentDescription(profile.description ?? '');
    setEducationLevel(profile.educationLevel ?? '');
    // Exit the archived editor so historical pages cannot become a foreground draft.
    releaseStoredCopyEditor();
  }

  const releaseClosedArchive = useEffectEvent((copyId: string) => {
    if (teacherCorrectionId !== copyId) return;
    restoreCurrentAssignmentSettings();
  });
  const archivedCopyClosed = interfaceMode === 'teacher' && !showAiSettings && !isAnalyzing
    && annotationGeneration.state.status !== 'running'
    && (showAssignmentsHome || teacherStep === 'overview' || teacherStep === 'rubric' || teacherStep === 'details');

  useEffect(() => {
    if (!archivedCopyClosed || !isFinalized || !currentCorrectionId) return;
    // The correction was archived before it became finalized. Wait for any
    // later annotation write, and ignore an obsolete exit if the copy reopens.
    let stillClosed = true;
    const closedId = currentCorrectionId;
    void annotationWrite.current.then(() => {
      if (stillClosed) releaseClosedArchive(closedId);
    });
    return () => { stillClosed = false; };
  }, [archivedCopyClosed, isFinalized, currentCorrectionId, annotationWrite]);

  return {
    restoreCurrentAssignmentSettings, releaseStoredCopyEditor,
  };
}
