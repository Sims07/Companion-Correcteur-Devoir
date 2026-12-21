import type { AssignmentProfile } from '../useAssignmentWorkspace.ts';
import { browserPageHash } from '../../domain/browserNavigation.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function createNotebookReview({
  teacherWorkspace, queueWorkspace, copyReview, correctionQueueService, correctionOverview, copyRelease,
  workspaceRoute, gradebook, assignmentLifecycle,
}: Pick<WorkspaceBindings,
  'teacherWorkspace' | 'queueWorkspace' | 'copyReview' | 'correctionQueueService' | 'correctionOverview' |
  'copyRelease' | 'workspaceRoute' | 'gradebook' | 'assignmentLifecycle'
>) {
  const {
    savingNotebookDraft, teacherStep, setSavingNotebookDraft, setNotebookSession, setShowAssignmentsHome,
    setShowCopyIntake, setTeacherStep, setStartWithResults, setExpertGradebook, setReturnCorrectionId,
    setLastNotebookId, activeAssignmentId, setVoiceNotebookAssignmentId, lastTeacherPages,
  } = teacherWorkspace;
  const { currentBackgroundJobId } = queueWorkspace;
  const {
    isFinalized, annotationWrite, review, teacherQuestions, copyAnnotations, annotationWriteStatus,
  } = copyReview;
  const { backgroundService } = correctionQueueService;
  const { currentCopyIdRef } = correctionOverview;
  const { releaseStoredCopyEditor, restoreCurrentAssignmentSettings } = copyRelease;
  const { setError, setBrowserNavigationRequest } = workspaceRoute;
  const { gradebookView } = gradebook;
  const { switchAssignment } = assignmentLifecycle;

  async function leaveNotebookReview(destination: boolean | 'rubric' | 'copies' | 'home' = false) {
    if (savingNotebookDraft) return;
    if (currentBackgroundJobId && !isFinalized && teacherStep === 'review') {
      const queuedId = currentBackgroundJobId;
      setSavingNotebookDraft(true);
      try {
        await annotationWrite.current;
        if (review.length || teacherQuestions || copyAnnotations.length || annotationWriteStatus.current.get(queuedId)?.failed) {
          await backgroundService.saveReviewDraft(queuedId, review, teacherQuestions, copyAnnotations);
        }
        if (currentCopyIdRef.current !== queuedId) return;
        annotationWriteStatus.current.delete(queuedId);
        releaseStoredCopyEditor();
        // Keep the assignment's reference subject ready for the next copy.
      } catch {
        setError('Impossible de conserver votre vérification. Vérifiez le stockage local puis réessayez.');
        return;
      } finally {
        setSavingNotebookDraft(false);
      }
    }
    if (destination === 'home') {
      setNotebookSession(undefined);
      setShowAssignmentsHome(true);
    } else if (destination === 'rubric' || destination === 'copies') {
      restoreCurrentAssignmentSettings();
      setShowCopyIntake(false);
      setTeacherStep(destination === 'rubric' ? 'rubric' : 'overview');
    } else {
      returnToNotebook();
      setStartWithResults(destination);
    }
  }

  function returnToNotebook(correctionId?: string) {
    // A resumed correction can outlive the carnet's in-memory view selection.
    // Restore the carnet without changing the user's Laboratory preferences.
    setExpertGradebook(true);
    setReturnCorrectionId(correctionId);
    setNotebookSession(undefined);
    setStartWithResults(false);
    setLastNotebookId(activeAssignmentId);
    setVoiceNotebookAssignmentId(activeAssignmentId);
    setShowCopyIntake(false);
    setShowAssignmentsHome(true);
  }

  function resumeAssignment(profile: AssignmentProfile, destination?: 'rubric' | 'copies') {
    setNotebookSession(undefined);
    if (destination || (profile.simpleRubric && gradebookView)) {
      if (gradebookView) setNotebookSession(profile.id);
      if (profile.id === activeAssignmentId) restoreCurrentAssignmentSettings();
      else switchAssignment(profile);
      setShowCopyIntake(false);
      if (destination === 'copies') {
        teacherWorkspace.setCopyOverviewQuery('');
        teacherWorkspace.setCopyOverviewFilter('all');
        teacherWorkspace.setCopyOverviewFilterTouched(true);
      }
      setTeacherStep(destination === 'copies' ? 'overview' : 'rubric');
      setShowAssignmentsHome(false);
      return;
    }
    const previous = lastTeacherPages.current.get(profile.id);
    // Reuse the same route restoration and missing-copy fallback as browser navigation.
    if (previous && (previous.section !== 'new-copy' || profile.id === activeAssignmentId)) {
      const target = previous.kind === 'teacher' ? { ...previous, notebook: undefined } : previous;
      window.history.pushState(null, '', browserPageHash(target));
      setBrowserNavigationRequest(target);
    } else if (profile.id !== activeAssignmentId) {
      switchAssignment(profile);
    }
    setShowAssignmentsHome(false);
  }

  return {
    returnToNotebook, leaveNotebookReview, resumeAssignment,
  };
}
