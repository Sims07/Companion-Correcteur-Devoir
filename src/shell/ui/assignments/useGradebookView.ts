import { Gradebook } from '../../../correction/ui/Gradebook.tsx';
import type { VoiceNotebookPort } from '../../../correction/ports/voiceNotebook.ts';
import { useCallback, useMemo } from 'react';
import type { Rubric } from '../../../correction/domain/rubric.ts';
import { getArchivedCorrectionsForAssignment } from '../../../correction/domain/assignmentOverview.ts';
import { AssignmentsHome, type AssignmentCardProfile } from '../../../correction/ui/AssignmentsHome.tsx';
import { projectNotebookCorrections } from '../../../correction/domain/notebookArchivedCorrections.ts';
import { alignNotebookQuestions, notebookQuestions } from '../../../correction/domain/notebookRoster.ts';
import { createNotebook, validNotebookQuestions } from '../../../correction/domain/voiceNotebook.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function useGradebookView({
  teacherWorkspace, teacherModels, workspaceRoute, queueWorkspace, copyReview, services, currentPage,
}: Pick<WorkspaceBindings,
  'teacherWorkspace' | 'teacherModels' | 'workspaceRoute' | 'queueWorkspace' | 'copyReview' | 'services' |
  'currentPage'
>) {
  const {
    voiceDictationOverride, expertGradebook, assignmentProfiles, voiceNotebookAssignmentId, showAiSettings,
  } = teacherWorkspace;
  const { operationalConfiguration, teacherConnection, teacherGenerationModel } = teacherModels;
  const { visibility, interfaceMode } = workspaceRoute;
  const { allBackgroundJobs } = queueWorkspace;
  const { archivedCorrections } = copyReview;
  const { voiceNotebook } = services;
  const { showingAssignmentLanding } = currentPage;

  const voiceDictationSettings = voiceDictationOverride ?? {
    relay: '', relayToken: '',
    connection: operationalConfiguration.primary.provider === 'lmstudio'
      ? { endpoint: teacherConnection.endpoint, model: teacherGenerationModel, token: teacherConnection.apiKey }
      : { endpoint: '', model: '', token: '' },
  };
  const gradebookView = !visibility.laboratory || expertGradebook;
  const AssignmentLanding = gradebookView ? Gradebook : AssignmentsHome;
  const voiceNotebookProfile = assignmentProfiles.find(profile => profile.id === voiceNotebookAssignmentId);
  const notebookJobs = allBackgroundJobs.filter(job => job.assignmentId === voiceNotebookProfile?.id && job.status !== 'completed');
  const notebookCorrections = useMemo(() => voiceNotebookProfile
    ? getArchivedCorrectionsForAssignment(assignmentProfiles, archivedCorrections, voiceNotebookProfile.id) : [],
  [assignmentProfiles, archivedCorrections, voiceNotebookProfile]);
  const questionsForNotebook = (assignmentId: string, criteria: Rubric['criteria']) => {
    let saved: ReturnType<VoiceNotebookPort['load']> = null;
    try { saved = voiceNotebook?.load(assignmentId) ?? null; }
    catch { /* The notebook and roster show their own storage error state. */ }
    return notebookQuestions(criteria, saved ?? undefined);
  };
  const readGradebookNotebook = useCallback((profile: AssignmentCardProfile) => {
    const saved = voiceNotebook?.load(profile.id) ?? null;
    const corrections = getArchivedCorrectionsForAssignment(assignmentProfiles, archivedCorrections, profile.id);
    if (!corrections.length && !saved) return saved;
    const questions = notebookQuestions(profile.rubric.criteria, saved ?? undefined);
    if (!validNotebookQuestions(questions)) return saved;
    const initial = saved ? alignNotebookQuestions(saved, questions) : createNotebook(profile.id, questions);
    return projectNotebookCorrections(initial, questions, corrections).notebook;
  }, [assignmentProfiles, archivedCorrections, voiceNotebook]);
  const voiceNotebookVisible = !showAiSettings && interfaceMode === 'teacher' && showingAssignmentLanding && Boolean(voiceNotebookProfile);
  const showingWorkspaceContent = !showAiSettings && interfaceMode !== 'debug' && !(interfaceMode === 'teacher' && showingAssignmentLanding);

  return {
    gradebookView, questionsForNotebook, readGradebookNotebook, showingWorkspaceContent, voiceNotebookVisible,
    voiceNotebookProfile, notebookCorrections, notebookJobs, voiceDictationSettings, AssignmentLanding,
  };
}
