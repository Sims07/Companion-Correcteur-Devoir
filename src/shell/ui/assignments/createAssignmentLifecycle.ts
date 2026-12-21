import { assignmentProfilesKey, activeAssignmentKey, noAssignment, defaultQuestion, type AssignmentProfile } from '../useAssignmentWorkspace.ts';
import { categoryOffset, locationOf, orderGradebookItems, type AssessmentType } from '../../../correction/domain/gradebook.ts';
import { restoreCopyAnnotations } from '../../../correction/domain/copyAnnotationFeature.ts';
import { getTeacherEntryStep } from '../../../correction/domain/teacherJourney.ts';
import { initialAssignmentRubric } from '../../../correction/domain/assignmentKind.ts';
import type { NewAssignmentDetails } from '../../../correction/ui/components/AssignmentCreationPanel.tsx';
import { duplicateAssignmentProfile } from '../../../correction/domain/teacherWorkflow.ts';
import type { AssignmentDraft } from '../workspaceTypes.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function createAssignmentLifecycle({
  teacherWorkspace, copyPages, copyReview, correctionProgress, queueWorkspace, rubricImportState,
  workspaceRoute, diagnosticHistory, evaluationWorkspace, correctionQueueService, services,
}: Pick<WorkspaceBindings,
  'teacherWorkspace' | 'copyPages' | 'copyReview' | 'correctionProgress' | 'queueWorkspace' | 'rubricImportState' |
  'workspaceRoute' | 'diagnosticHistory' | 'evaluationWorkspace' | 'correctionQueueService' | 'services'
>) {
  const {
    foregroundExecution, setShowCopyIntake, setActiveAssignmentId, setAssignmentKind, setSimpleRubric,
    setAssignmentTitle, setAssignmentDescription, setEducationLevel, setClassLabel, setAssessmentType,
    setAssessmentDate, setRubric, assignmentDrafts, setAssignmentDrafts, setCopyOverviewNotice,
    setShowAiSettings, setTeacherStep, activeAssignmentId, assignmentProfiles, setAssignmentProfiles,
    setGradebookSelection, setAssignmentRemovalError, lastTeacherPages, lastNotebookId, setLastNotebookId,
    voiceNotebookAssignmentId, setVoiceNotebookAssignmentId, setShowAssignmentsHome, setPendingRemoval,
  } = teacherWorkspace;
  const {
    images, originalImages, transcription, subjectImages, subjectTranscription, scientificDiagramAnalysis,
    pageClassifications, manualRotationAngles, setCorrectionMode, setHasScientificDiagrams,
    setScientificDiagramAnalysis, setPageClassifications, setManualRotationAngles, setRotationSuggestions,
    setScientificDiagramError, setImages, setOriginalImages, setTranscription, setSubjectImages,
    setSubjectTranscription,
  } = copyPages;
  const {
    proposal, review, copyAnnotations, teacherQuestions, studentLabel, studentIdentity, currentCorrectionId,
    isFinalized, reviewMessage, detectTeacherAnnotations, annotationInkColor, annotationInkColorApplied,
    setShowOnlyFlagged, setFocusedEvidencePage, setProposal, setCopyAnnotations, setReview,
    setTeacherQuestions, setStudentLabel, setStudentIdentity, setDetectTeacherAnnotations,
    setAnnotationInkColor, setAnnotationInkColorApplied, setAnnotationInkColorPreview, setCurrentCorrectionId,
    setIsFinalized, setReviewMessage, annotationWrite, foregroundDraft,
  } = copyReview;
  const { teacherAnnotations, setTeacherAnnotations, isAnalyzing } = correctionProgress;
  const { setCurrentBackgroundJobId, currentBackgroundJobId } = queueWorkspace;
  const { setExpandedCriterionId, setQuestion } = rubricImportState;
  const { setError, interfaceMode } = workspaceRoute;
  const { setStreamedOutput } = diagnosticHistory;
  const { setDiagnosticRuns } = evaluationWorkspace;
  const { backgroundService } = correctionQueueService;
  const { voiceNotebook } = services;

  function captureActiveDraft(): AssignmentDraft {
    return {
      executionSnapshot: foregroundExecution.current,
      images, originalImages, transcription, subjectImages, subjectTranscription, proposal, review, copyAnnotations,
      teacherQuestions, studentLabel, studentIdentity, currentCorrectionId, isFinalized, reviewMessage, detectTeacherAnnotations, teacherAnnotations, scientificDiagramAnalysis, scientificPageClassifications: pageClassifications,
      annotationInkColor, annotationInkColorApplied, manualRotationAngles,
    };
  }

  function applyAssignment(profile: AssignmentProfile) {
    setShowCopyIntake(false);
    setCurrentBackgroundJobId(null);
    setShowOnlyFlagged(true);
    setFocusedEvidencePage(null);
    setActiveAssignmentId(profile.id);
    setAssignmentKind(profile.kind ?? 'standard');
    setSimpleRubric(profile.simpleRubric === true);
    setAssignmentTitle(profile.title);
    setAssignmentDescription(profile.description ?? '');
    setEducationLevel(profile.educationLevel ?? '');
    setClassLabel(profile.classLabel ?? '');
    setAssessmentType(profile.assessmentType);
    setAssessmentDate(profile.assessmentDate ?? '');
    setRubric(profile.rubric);
    setExpandedCriterionId(profile.rubric.criteria[0]?.id ?? null);
    setQuestion(profile.question);
    setCorrectionMode(profile.correctionMode);
    setHasScientificDiagrams(profile.hasScientificDiagrams ?? false);
    const draft = assignmentDrafts[profile.id];
    // The active editor now owns this fallback; do not retain a second cache entry.
    setAssignmentDrafts(current => {
      if (!current[profile.id]) return current;
      const next = { ...current };
      delete next[profile.id];
      return next;
    });
    foregroundExecution.current = draft?.executionSnapshot;
    setScientificDiagramAnalysis(draft?.scientificDiagramAnalysis ?? null);
    setPageClassifications(draft?.scientificPageClassifications ?? null);
    setManualRotationAngles(draft?.manualRotationAngles ?? {});
    setRotationSuggestions({});
    setScientificDiagramError('');
    setImages(draft?.images ?? []);
    setOriginalImages(draft?.originalImages ?? draft?.images ?? []);
    setTranscription(draft?.transcription ?? null);
    setSubjectImages(draft?.subjectImages ?? []);
    setSubjectTranscription(draft?.subjectTranscription ?? null);
    setProposal(draft?.proposal ?? null);
    setCopyAnnotations(restoreCopyAnnotations(draft?.copyAnnotations, draft?.review ?? []));
    setReview((draft?.review ?? []).map((item) => item.decision === 'pending' ? { ...item, decision: 'accepted' as const } : item));
    setTeacherQuestions(draft?.teacherQuestions ?? '');
    setStudentLabel(draft?.studentLabel ?? '');
    setStudentIdentity(draft?.studentIdentity ?? null);
    setDetectTeacherAnnotations(draft?.detectTeacherAnnotations ?? false);
    setAnnotationInkColor(draft?.annotationInkColor ?? profile.annotationInkColor ?? 'none');
    setAnnotationInkColorApplied(draft?.annotationInkColorApplied ?? true);
    setAnnotationInkColorPreview(null);
    setTeacherAnnotations(draft?.teacherAnnotations ?? '');
    setCurrentCorrectionId(draft?.currentCorrectionId ?? null);
    setIsFinalized(draft?.isFinalized ?? false);
    setReviewMessage(draft?.reviewMessage ?? '');
    setCopyOverviewNotice('');
    setError('');
    setStreamedOutput('');
    setDiagnosticRuns([]);
    setShowAiSettings(false);
    setTeacherStep(getTeacherEntryStep(profile.rubric) === 'copies' ? 'overview' : 'rubric');
  }

  function preserveDepartingDraft() {
    if (!activeAssignmentId) return;
    const id = activeAssignmentId;
    const draft = captureActiveDraft();
    // Keep an emergency fallback until the exact snapshot is durably saved.
    // Never evict on a failed write or if a newer visit replaced the snapshot.
    setAssignmentDrafts(current => ({ ...current, [id]: draft }));
    const evict = () => setAssignmentDrafts(current => {
      if (current[id] !== draft) return current;
      const next = { ...current };
      delete next[id];
      return next;
    });
    if (interfaceMode !== 'teacher') return;
    if (isFinalized && currentCorrectionId) {
      // Finalized copies are already available from the archive by their route.
      evict();
    } else if (currentBackgroundJobId) {
      void annotationWrite.current.then(() => backgroundService.saveReviewDraft(
        currentBackgroundJobId, draft.review, draft.teacherQuestions, draft.copyAnnotations,
      )).then(evict).catch(() => undefined);
    } else if (foregroundDraft.ready && (draft.images.length || draft.subjectImages.length || draft.subjectTranscription)) {
      void foregroundDraft.persistNow(draft).then(evict).catch(() => undefined);
    }
  }

  function switchAssignment(profile: AssignmentProfile) {
    if (isAnalyzing || profile.id === activeAssignmentId) return;
    preserveDepartingDraft();
    applyAssignment(profile);
  }

  function classifyAssignment(id: string, type: AssessmentType | undefined) {
    if (isAnalyzing) return false;
    const target = assignmentProfiles.find(profile => profile.id === id);
    if (!target) return false;
    const updated = { ...target, assessmentType: type };
    const next = assignmentProfiles.map(profile => profile.id === id ? updated : profile);
    try {
      window.localStorage.setItem(assignmentProfilesKey, JSON.stringify(next));
    } catch {
      return false;
    }
    setAssignmentProfiles(next);
    if (id === activeAssignmentId) setAssessmentType(type);
    const location = locationOf(updated);
    const cohort = orderGradebookItems(next.map(profile => ({ profile, ...locationOf(profile) }))
      .filter(item => item.year === location.year && item.level === location.level && item.group === location.group));
    setGradebookSelection(current => ({
      ...location, marks: current?.marks ?? false, offset: categoryOffset(cohort, id, location.category),
    }));
    return true;
  }

  function renameAssignment(id: string, value: string) {
    const title = value.trim();
    if (isAnalyzing || !title || !assignmentProfiles.some(profile => profile.id === id)) return false;
    const next = assignmentProfiles.map(profile => profile.id === id ? { ...profile, title } : profile);
    try {
      window.localStorage.setItem(assignmentProfilesKey, JSON.stringify(next));
    } catch {
      return false;
    }
    setAssignmentProfiles(next);
    // Keep an open historical copy on its original title. Its workspace title
    // will be restored from the live assignment on returning to the rubric.
    if (id === activeAssignmentId && !(isFinalized && currentCorrectionId)) setAssignmentTitle(title);
    return true;
  }

  function deleteAssignment(profile: AssignmentProfile) {
    if (isAnalyzing || !assignmentProfiles.some(item => item.id === profile.id)) return;

    const nextProfiles = assignmentProfiles.filter((item) => item.id !== profile.id);
    // The empty array is intentional; only a missing or invalid store seeds the legacy example.
    // Deleting another assignment does not change the active assignment or trigger its autosave.
    try {
      window.localStorage.setItem(assignmentProfilesKey, JSON.stringify(nextProfiles));
    } catch {
      setAssignmentRemovalError('Impossible d’enregistrer la suppression. Le devoir n’a pas été supprimé.');
      return;
    }
    try {
      voiceNotebook?.remove(profile.id);
    } catch {
      try {
        window.localStorage.setItem(assignmentProfilesKey, JSON.stringify(assignmentProfiles));
        setAssignmentRemovalError('Le Carnet vocal n’a pas pu être retiré du stockage local. Le devoir n’a pas été supprimé.');
      } catch {
        setAssignmentRemovalError('Impossible de confirmer la suppression dans le stockage local. Les notes du devoir ont été conservées.');
      }
      return;
    }
    setAssignmentRemovalError('');
    setAssignmentProfiles(nextProfiles);
    setAssignmentDrafts((current) => {
      const next = { ...current };
      delete next[profile.id];
      return next;
    });

    lastTeacherPages.current.delete(profile.id);
    if (lastNotebookId === profile.id) setLastNotebookId(undefined);
    if (voiceNotebookAssignmentId === profile.id) setVoiceNotebookAssignmentId(null);
    if (!nextProfiles.length) {
      applyAssignment(noAssignment);
      setGradebookSelection(undefined);
      setShowAssignmentsHome(true);
      // A stale active pointer is harmless (reads only accept an existing profile).
      try { window.localStorage.removeItem(activeAssignmentKey); } catch { /* The empty list has already been saved. */ }
    } else if (profile.id === activeAssignmentId) {
      const deletedIndex = assignmentProfiles.findIndex((item) => item.id === profile.id);
      const nextActive = nextProfiles[Math.max(0, deletedIndex - 1)] ?? nextProfiles[0];
      applyAssignment(nextActive);
    }
  }

  function requestDeleteAssignment(profile: AssignmentProfile) {
    if (!isAnalyzing && assignmentProfiles.some(item => item.id === profile.id)) setPendingRemoval({ kind: 'assignment', profile });
  }

  function createNewAssignment(details: NewAssignmentDetails) {
    if (isAnalyzing || !details.title.trim()) return;
    preserveDepartingDraft();
    const profile: AssignmentProfile = {
      id: 'assignment-' + crypto.randomUUID(),
      title: details.title.trim(),
      description: details.description.trim(),
      educationLevel: details.educationLevel,
      classLabel: details.classLabel,
      assessmentDate: details.assessmentDate,
      assessmentType: details.assessmentType,
      simpleRubric: details.kind !== 'scientific-diagram',
      rubric: initialAssignmentRubric(details.kind ?? 'standard', details.title),
      question: details.description.trim() || (details.kind === 'scientific-diagram'
        ? 'Évalue uniquement les éléments observables du dessin scientifique selon le barème fourni.'
        : defaultQuestion),
      correctionMode: 'integrated',
      kind: details.kind ?? 'standard',
      hasScientificDiagrams: details.kind === 'scientific-diagram',
    };
    setAssignmentProfiles((current) => [...current, profile]);
    applyAssignment(profile);
    setExpandedCriterionId(null);
  }

  function duplicateAssignment(source: AssignmentProfile) {
    if (isAnalyzing) return;
    preserveDepartingDraft();
    const duplicate = duplicateAssignmentProfile(source, 'assignment-' + crypto.randomUUID());
    setAssignmentProfiles((current) => [...current, duplicate]);
    applyAssignment(duplicate);
    setTeacherStep('rubric');
    setShowAssignmentsHome(false);
  }

  return {
    switchAssignment, classifyAssignment, renameAssignment, createNewAssignment, duplicateAssignment,
    requestDeleteAssignment, deleteAssignment,
  };
}
