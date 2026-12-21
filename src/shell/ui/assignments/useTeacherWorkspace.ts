import { initialRubric, type AssignmentProfile, useAssignmentWorkspace } from '../useAssignmentWorkspace.ts';
import { useNotebookNavigation } from '../useNotebookNavigation.ts';
import type { VoiceDictationSettings } from '../../../correction/ports/voiceNotebook.ts';
import { describeExecution, type CorrectionExecutionSnapshot } from '../../../correction/domain/operationalConfiguration.ts';
import { useRef, useState } from 'react';
import type { Rubric } from '../../../correction/domain/rubric.ts';
import { getTeacherEntryStep } from '../../../correction/domain/teacherJourney.ts';
import type { BackgroundCorrectionJob } from '../../../correction/domain/backgroundCorrection.ts';
import { parseBrowserPage, type BrowserPage } from '../../domain/browserNavigation.ts';
import { useCopyOverviewNavigation } from '../../../correction/ui/useCopyOverviewNavigation.ts';
import type { AssignmentDraft } from '../workspaceTypes.ts';
import { useLaboratoryInput } from '../laboratory/useLaboratoryInput.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function useTeacherWorkspace({ services, workspaceRoute }: Pick<WorkspaceBindings, 'services' | 'workspaceRoute'>) {
  const { voiceNotebook } = services;
  const { interfaceMode, inLaboratory } = workspaceRoute;

  const {
    initialAssignment, assignmentProfiles, setAssignmentProfiles, activeAssignmentId, setActiveAssignmentId,
    simpleRubric, setSimpleRubric, assignmentKind, setAssignmentKind,
    isScientificDiagramAssignment, showAssignmentsHome, setShowAssignmentsHome, assignmentTitle,
    setAssignmentTitle, assignmentDescription, setAssignmentDescription, educationLevel,
    setEducationLevel, classLabel, setClassLabel, assessmentType, setAssessmentType,
    assessmentDate, setAssessmentDate,
  } = useAssignmentWorkspace();
  const [voiceDictationOverride, setVoiceDictationSettings] = useState<VoiceDictationSettings | null>(
    () => voiceNotebook?.preferences?.load() ?? null,
  );
  const {
    startWithResults, setStartWithResults, savingNotebookDraft, setSavingNotebookDraft,
    notebookSession, setNotebookSession, returnCorrectionId, setReturnCorrectionId,
    lastNotebookId, setLastNotebookId, voiceNotebookAssignmentId, setVoiceNotebookAssignmentId,
    expertGradebook, setExpertGradebook, gradebookSelection, setGradebookSelection,
  } = useNotebookNavigation();
  const [assignmentRemovalError, setAssignmentRemovalError] = useState('');
  const [pendingRemoval, setPendingRemoval] = useState<{ kind: 'assignment'; profile: AssignmentProfile } | { kind: 'copy'; job: BackgroundCorrectionJob } | null>(null);
  const [showCopyIntake, setShowCopyIntake] = useState(
    () => { const page = parseBrowserPage(window.location.hash); return page?.kind === 'teacher' && page.section === 'add'; });
  const [copyOverviewNotice, setCopyOverviewNotice] = useState('');
  const [assignmentDrafts, setAssignmentDrafts] = useState<Record<string, AssignmentDraft>>({});
  const [teacherStep, setTeacherStep] = useState<'details' | 'rubric' | 'overview' | 'copy' | 'progress' | 'review'>(() => {
    const page = parseBrowserPage(window.location.hash);
    if (page?.kind === 'teacher') {
      if (page.section === 'rubric') return 'rubric';
      if (page.section === 'new-copy') return 'copy';
      return 'overview'; // A selected copy must first be loaded from IndexedDB.
    }
    return getTeacherEntryStep(initialAssignment.rubric) === 'copies' ? 'overview' : 'rubric';
  });
  const [showAiSettings, setShowAiSettings] = useState(() => parseBrowserPage(window.location.hash)?.kind === 'ai-settings');
  const { filter: copyOverviewFilter, setFilter: setCopyOverviewFilter, filterTouched: copyOverviewFilterTouched,
    setFilterTouched: setCopyOverviewFilterTouched, query: copyOverviewQuery, setQuery: setCopyOverviewQuery } =
    useCopyOverviewNavigation(activeAssignmentId, interfaceMode === 'teacher' && !showAssignmentsHome && !showAiSettings && teacherStep === 'overview');
  const lastTeacherPages = useRef(new Map<string, Extract<BrowserPage, { kind: 'teacher' }>>());
  const [rubric, setRubric, teacherRubric] = useLaboratoryInput<Rubric>(inLaboratory, () => initialAssignment.rubric, () => structuredClone(initialRubric));
  const foregroundExecution = useRef<CorrectionExecutionSnapshot | undefined>(undefined);
  const [archivedExecution, setArchivedExecution] = useState<{ id: string; execution: ReturnType<typeof describeExecution> }>();

  return {
    teacherRubric, isScientificDiagramAssignment, initialAssignment, rubric, activeAssignmentId, teacherStep,
    showAssignmentsHome, showAiSettings, assignmentProfiles, foregroundExecution, assignmentDrafts,
    setTeacherStep, notebookSession, copyOverviewFilterTouched, setCopyOverviewFilter, savingNotebookDraft,
    assignmentTitle, assignmentDescription, educationLevel, classLabel, assessmentDate, assessmentType,
    assignmentKind, simpleRubric, setAssignmentProfiles, setRubric, setShowAiSettings, setShowAssignmentsHome,
    setCopyOverviewFilterTouched, setShowCopyIntake, setActiveAssignmentId, setAssignmentKind, setSimpleRubric,
    setAssignmentTitle, setAssignmentDescription, setEducationLevel, setClassLabel, setAssessmentType,
    setAssessmentDate, setAssignmentDrafts, setCopyOverviewNotice, setGradebookSelection,
    setAssignmentRemovalError, lastTeacherPages, lastNotebookId, setLastNotebookId, voiceNotebookAssignmentId,
    setVoiceNotebookAssignmentId, setPendingRemoval, setArchivedExecution, showCopyIntake,
    setSavingNotebookDraft, setNotebookSession, setStartWithResults, setExpertGradebook, setReturnCorrectionId,
    voiceDictationOverride, expertGradebook, assignmentRemovalError, returnCorrectionId, setCopyOverviewQuery,
    startWithResults, gradebookSelection, setVoiceDictationSettings, copyOverviewNotice, copyOverviewFilter,
    copyOverviewQuery, archivedExecution, pendingRemoval,
  };
}
