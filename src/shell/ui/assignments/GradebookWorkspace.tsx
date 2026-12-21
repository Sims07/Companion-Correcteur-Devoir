import { locationOf } from '../../../correction/domain/gradebook.ts';
import { lazy, Suspense } from 'react';
import { partitionScientificRubric } from '../../../correction/domain/scientificRubricRouting.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

const VoiceNotebook = lazy(() => import('../../../correction/ui/VoiceNotebook.tsx').then(module => ({ default: module.VoiceNotebook })));

export function GradebookWorkspace({
  services, gradebook, teacherWorkspace, correctionProgress, copyRelease, assignmentLifecycle, copyPages,
  copyReview, archiveEditor, notebookControls, notebookReview, workspaceRoute, currentPage, queueWorkspace,
}: Pick<WorkspaceBindings,
  'services' | 'gradebook' | 'teacherWorkspace' | 'correctionProgress' | 'copyRelease' |
  'assignmentLifecycle' | 'copyPages' | 'copyReview' | 'archiveEditor' | 'notebookControls' | 'notebookReview' |
  'workspaceRoute' | 'currentPage' | 'queueWorkspace'
>) {
  const { voiceNotebook, archiveService, service } = services;
  const {
    voiceNotebookProfile, questionsForNotebook, notebookCorrections, notebookJobs, gradebookView,
    voiceNotebookVisible, voiceDictationSettings, AssignmentLanding, readGradebookNotebook,
  } = gradebook;
  const {
    returnCorrectionId, activeAssignmentId, setNotebookSession, setVoiceNotebookAssignmentId, setTeacherStep,
    setCopyOverviewQuery, setCopyOverviewFilter, setCopyOverviewFilterTouched, setShowCopyIntake,
    setShowAssignmentsHome, setStartWithResults, startWithResults, setShowAiSettings, showAiSettings,
    setExpertGradebook, gradebookSelection, setGradebookSelection, lastNotebookId, assignmentProfiles,
    setReturnCorrectionId, setLastNotebookId,
  } = teacherWorkspace;
  const { isAnalyzing } = correctionProgress;
  const { restoreCurrentAssignmentSettings } = copyRelease;
  const {
    switchAssignment, classifyAssignment, renameAssignment, createNewAssignment, duplicateAssignment,
    requestDeleteAssignment,
  } = assignmentLifecycle;
  const { images } = copyPages;
  const { isFinalized, archivedCorrections, proposal } = copyReview;
  const { openArchivedCorrection } = archiveEditor;
  const { notebookActions } = notebookControls;
  const { resumeAssignment } = notebookReview;
  const { interfaceMode, visibility } = workspaceRoute;
  const { showingAssignmentLanding } = currentPage;
  const { allBackgroundJobs, currentBackgroundJobId } = queueWorkspace;

  return <>
      {voiceNotebook && voiceNotebookProfile && <Suspense fallback={<p role="status">Chargement…</p>}><VoiceNotebook
        key={voiceNotebookProfile.id}
        assignment={{
          id: voiceNotebookProfile.id,
          title: voiceNotebookProfile.title,
          context: locationOf(voiceNotebookProfile),
          date: voiceNotebookProfile.assessmentDate,
          questions: questionsForNotebook(voiceNotebookProfile.id, voiceNotebookProfile.rubric.criteria),
        }}
        voice={voiceNotebook}
        validatedCorrections={notebookCorrections}
        loadCorrection={archiveService.getCorrection}
        exportPdf={service.exportCopyAnnotationPdf}
        returnCorrectionId={returnCorrectionId}
        pendingCopies={notebookJobs.length}
        onCorrectCopies={gradebookView && voiceNotebookProfile.kind !== 'scientific-diagram'
          && partitionScientificRubric(voiceNotebookProfile.rubric).textCriteria.length > 0 && !isAnalyzing ? () => {
          if (voiceNotebookProfile.id === activeAssignmentId) restoreCurrentAssignmentSettings();
          else switchAssignment(voiceNotebookProfile);
          setNotebookSession(voiceNotebookProfile.id);
          setVoiceNotebookAssignmentId(null);
          setTeacherStep('overview');
          setCopyOverviewQuery('');
          setCopyOverviewFilter('all');
          setCopyOverviewFilterTouched(true);
          setShowCopyIntake(!notebookJobs.length && !(voiceNotebookProfile.id === activeAssignmentId && images.length && !isFinalized));
          setShowAssignmentsHome(false);
        } : undefined}
        onOpenCorrection={id => {
          const correction = notebookCorrections.find(item => item.id === id);
          if (!correction) return;
          openArchivedCorrection(correction, () => {
            if (gradebookView) setNotebookSession(voiceNotebookProfile.id);
            setStartWithResults(true);
            setShowAssignmentsHome(false);
          });
        }}
        gradebook={gradebookView}
        notebookActions={notebookActions}
        onChangeCategory={gradebookView && !isAnalyzing ? type => classifyAssignment(voiceNotebookProfile.id, type) : undefined}
        onRenameAssignment={gradebookView && !isAnalyzing ? title => renameAssignment(voiceNotebookProfile.id, title) : undefined}
        onRubric={gradebookView && !isAnalyzing ? () => {
          setVoiceNotebookAssignmentId(null);
          resumeAssignment(voiceNotebookProfile, 'rubric');
        } : undefined}
        initialResults={Boolean(startWithResults)} initialAdjustment={startWithResults === 'scale'}
        visible={voiceNotebookVisible}
        settings={voiceDictationSettings}
        onOpenSettings={() => setShowAiSettings(true)}
        onReturn={() => setVoiceNotebookAssignmentId(null)}
      /></Suspense>}
      {!showAiSettings && interfaceMode === 'teacher' && showingAssignmentLanding && !voiceNotebookVisible && <AssignmentLanding
        onToggleGradebook={visibility.laboratory ? () => setExpertGradebook(value => !value) : undefined}
        notebookActions={notebookActions}
        selection={gradebookSelection} onSelect={setGradebookSelection}
        advanced={visibility.laboratory} voice={voiceNotebook} readNotebook={readGradebookNotebook} lastNotebookId={lastNotebookId}
        assignments={assignmentProfiles}
        activeAssignmentId={activeAssignmentId}
        archivedCorrections={archivedCorrections}
        backgroundJobs={allBackgroundJobs}
        currentCopy={images.length > 0 && !isFinalized && !currentBackgroundJobId ? { assignmentId: activeAssignmentId, status: isAnalyzing ? 'processing' : proposal ? 'to-review' : 'to-do' } : null}
        onCreate={(details) => { createNewAssignment(details); setShowAssignmentsHome(false); }}
        onDuplicate={duplicateAssignment}
        onOpen={resumeAssignment}
        onOpenVoiceNotebook={voiceNotebook ? (profile, results) => { setReturnCorrectionId(undefined); setStartWithResults(Boolean(results)); setLastNotebookId(profile.id); setVoiceNotebookAssignmentId(profile.id); } : undefined}
        onDelete={requestDeleteAssignment}
        onReturn={() => { if (activeAssignmentId) setShowAssignmentsHome(false); }}
        disabled={isAnalyzing}
      />}
  </>;
}
