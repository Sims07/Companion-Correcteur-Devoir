import { assignmentProfilesKey, activeAssignmentKey, assignmentTitleKey, type AssignmentProfile } from '../useAssignmentWorkspace.ts';
import { useEffect } from 'react';
import { fingerprintRubric, LOCAL_MEMORY_RUBRIC_FINGERPRINT_KEY, LOCAL_MEMORY_RUBRIC_UPDATED_EVENT } from '../../../correction/domain/localMemory.ts';
import { rubricAsJson } from '../rubric/rubricAsJson.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function useAssignmentPersistence({
  teacherWorkspace, workspaceRoute, copyReview, rubricImportState, copyPages, services,
}: Pick<WorkspaceBindings,
  'teacherWorkspace' | 'workspaceRoute' | 'copyReview' | 'rubricImportState' | 'copyPages' | 'services'
>) {
  const {
    activeAssignmentId, assignmentTitle, assignmentDescription, educationLevel, classLabel, assessmentDate,
    assessmentType, rubric, assignmentKind, simpleRubric, setAssignmentProfiles,
  } = teacherWorkspace;
  const { interfaceMode, setError } = workspaceRoute;
  const { isFinalized, currentCorrectionId, setArchivedCorrections } = copyReview;
  const { question } = rubricImportState;
  const { correctionMode, hasScientificDiagrams } = copyPages;
  const { archiveService } = services;

  useEffect(() => {
    // An archived correction displays its historical rubric for review. Never
    // overwrite the assignment's current rubric with that old snapshot.
    if (!activeAssignmentId || interfaceMode !== 'teacher' || (isFinalized && currentCorrectionId)) return;
    const current: AssignmentProfile = { id: activeAssignmentId, title: assignmentTitle, description: assignmentDescription, educationLevel, classLabel, assessmentDate, assessmentType, rubric, question, correctionMode, hasScientificDiagrams, kind: assignmentKind, simpleRubric };
    setAssignmentProfiles((profiles) => {
      const next = profiles.some((profile) => profile.id === activeAssignmentId)
        ? profiles.map((profile) => profile.id === activeAssignmentId ? { ...profile, ...current } : profile)
        : [...profiles, current];
      try {
        window.localStorage.setItem(assignmentProfilesKey, JSON.stringify(next));
        window.localStorage.setItem(activeAssignmentKey, activeAssignmentId);
        window.localStorage.setItem(assignmentTitleKey, assignmentTitle);
        window.localStorage.setItem(LOCAL_MEMORY_RUBRIC_FINGERPRINT_KEY, fingerprintRubric(rubric.title, rubricAsJson(rubric)));
        queueMicrotask(() => window.dispatchEvent(new Event(LOCAL_MEMORY_RUBRIC_UPDATED_EVENT)));
      } catch { /* Keep the current assignment usable when browser storage is unavailable. */ }
      return next;
    });
  }, [setAssignmentProfiles, activeAssignmentId, assignmentTitle, assignmentDescription, educationLevel, classLabel, assessmentDate, assessmentType, rubric, question, correctionMode, hasScientificDiagrams, assignmentKind, simpleRubric, isFinalized, currentCorrectionId, interfaceMode]);

  useEffect(() => {
    let active = true;
    void (archiveService.listCorrectionSummaries?.() ?? archiveService.listCorrections()).then((items) => {
      if (active) setArchivedCorrections(items.filter((item) => Boolean(item.snapshot)));
    }).catch(() => {
      if (active) setError('Impossible de lire les corrections enregistrées sur cet appareil.');
    });
    return () => { active = false; };
  }, [archiveService, setArchivedCorrections, setError]);
}
