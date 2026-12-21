import { restoredModelId } from '../../../evaluation/ui/components/ScientificDiagramRadar.tsx';
import { buildLocalDecisionBenchmark } from '../../../evaluation/domain/localDecisionBenchmark.ts';
import { DiagramRubricQuickAccess } from '../../../correction/ui/components/DiagramRubricQuickAccess.tsx';
import { ObservabilityDashboard } from '../ObservabilityDashboard.tsx';
import { TeacherWorkspaceNavigation } from '../../../correction/ui/components/TeacherWorkspaceNavigation.tsx';
import { Button, StatusNotice } from '../../../shared/ui/design-system/index.ts';
import { formatElapsed } from '../diagnostics/diagnosticTimings.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function WorkspaceHeading({
  gradebook, workspaceRoute, correctionOverview, rubricView, notebookControls, correctionProgress,
  queueWorkspace, teacherWorkspace, notebookReview, copyReview, reviewReadiness, copyRelease, copyNavigator,
  copyPages, diagnosticHistory, services, evaluationWorkspace,
}: Pick<WorkspaceBindings,
  'gradebook' | 'workspaceRoute' | 'correctionOverview' | 'rubricView' | 'notebookControls' |
  'correctionProgress' | 'queueWorkspace' | 'teacherWorkspace' | 'notebookReview' | 'copyReview' |
  'reviewReadiness' | 'copyRelease' | 'copyNavigator' | 'copyPages' | 'diagnosticHistory' | 'services' |
  'evaluationWorkspace'
>) {
  const { showingWorkspaceContent } = gradebook;
  const { interfaceMode, setInterfaceMode, visibility } = workspaceRoute;
  const {
    fromNotebook, writtenOnly, writtenRubric, validation, compactReview, copyNavigation, currentCopyId,
    diagramIssue, setNetworkInitialFilter,
  } = correctionOverview;
  const { assistedRubric } = rubricView;
  const { notebookOverview, notebookDetail } = notebookControls;
  const { isAnalyzing, analysisStage, elapsedSeconds, timingHistory, busy } = correctionProgress;
  const { isPreparingSeriesCopies, currentBackgroundJobId, backgroundJobs } = queueWorkspace;
  const {
    savingNotebookDraft, teacherStep, rubric, assignmentTitle, assignmentProfiles, activeAssignmentId,
    showAiSettings, setShowAiSettings, setShowAssignmentsHome, setShowCopyIntake, setTeacherStep,
    isScientificDiagramAssignment,
  } = teacherWorkspace;
  const { leaveNotebookReview } = notebookReview;
  const { studentLabel, currentCorrectionId, isFinalized, foregroundDraft } = copyReview;
  const { gradingModelsReady } = reviewReadiness;
  const { restoreCurrentAssignmentSettings } = copyRelease;
  const { openCopyNavigationItem } = copyNavigator;
  const { images } = copyPages;
  const { observabilityRecords } = diagnosticHistory;
  const { storageDiagnosticsService, experimentalLab } = services;
  const {
    setEvaluationWorkspaceStep, evaluationJourney, dashboardOpen, setDashboardModel, evaluationWorkspaceStep,
    diagramLabView, biologyRadarOpen, setDiagramLabView, setBiologyRadarOpen, modelEvaluationResults,
    campaignsOpen, showCampaigns, setEvaluationEditorOpen,
  } = evaluationWorkspace;

  return <>
      {showingWorkspaceContent && <>
      {interfaceMode === 'teacher' && (fromNotebook || writtenOnly) && !assistedRubric && !notebookOverview && !notebookDetail && <div className="ds-action-group">
        <Button variant="secondary" disabled={isAnalyzing || isPreparingSeriesCopies || savingNotebookDraft} onClick={() => void leaveNotebookReview()}>
          {savingNotebookDraft ? 'Enregistrement en cours…' : 'Retour à la saisie des notes'}
        </Button>
      </div>}
      {interfaceMode === 'teacher' && (fromNotebook || writtenOnly) && !assistedRubric && !notebookOverview
        && teacherStep !== 'rubric' && writtenRubric.criteria.length < rubric.criteria.length && <StatusNotice tone="info">
          Seules les réponses écrites sont proposées par l’IA. Complétez les schémas dans le carnet.
        </StatusNotice>}
      {interfaceMode === 'teacher' && !assistedRubric && !notebookOverview && !notebookDetail && <TeacherWorkspaceNavigation
        assignmentTitle={assignmentTitle}
        studentLabel={studentLabel}
        educationLevel={assignmentProfiles.find((profile) => profile.id === activeAssignmentId)?.educationLevel}
        maximumPoints={validation.maximumPoints}
        activeSection={teacherStep === 'rubric' || teacherStep === 'details' ? 'rubric' : 'copies'}
        compactReview={compactReview}
        isCopyView={teacherStep === 'copy' || teacherStep === 'progress' || teacherStep === 'review'}
        showCopyRail={(teacherStep === 'review' || (teacherStep === 'rubric' && copyNavigation.copies.length > 0) || (teacherStep === 'copy' && Boolean(currentBackgroundJobId || currentCorrectionId))) && !showAiSettings}
        copies={copyNavigation.copies.map((copy) => ({
          id: copy.id,
          label: copy.label,
          status: copy.status,
          score: copy.score,
          updatedAt: copy.updatedAt,
        }))}
        activeCopyId={currentCopyId}
        aiConfigured={gradingModelsReady}
        isAnalyzing={isAnalyzing}
        processingStatus={isAnalyzing ? analysisStage === 'checking' ? 'Préparation de la correction' : analysisStage === 'reading' ? 'Lecture de la copie' : 'Correction des réponses' : backgroundJobs.some(job => job.assignmentId === activeAssignmentId && job.status === 'processing') ? 'Correction en cours dans le suivi des copies' : 'Aucune correction en cours'}
        processingDetail={isAnalyzing ? formatElapsed(elapsedSeconds) + ' écoulées' : backgroundJobs.some(job => job.assignmentId === activeAssignmentId && job.status === 'processing') ? 'Consultez la progression dans Suivi des copies' : 'Sélectionnez une copie à corriger'}
        onBackToAssignments={() => { setShowAiSettings(false); setShowAssignmentsHome(true); }}
        onSelectCopies={() => { restoreCurrentAssignmentSettings(); setShowAiSettings(false); setShowCopyIntake(false); setTeacherStep('overview'); }}
        onSelectRubric={() => { restoreCurrentAssignmentSettings(); setShowAiSettings(false); setShowCopyIntake(false); setTeacherStep('rubric'); }}
        onOpenSettings={() => setShowAiSettings(true)}
        canOpenNextReviewCopy={Boolean(copyNavigation.nextCopyToReview)}
        nextReviewCopyLabel={copyNavigation.nextCopyToReview?.label ?? null}
        onOpenNextReviewCopy={() => { const next = copyNavigation.nextCopyToReview; if (next) void openCopyNavigationItem(next.id); }}
        onOpenCopy={(copyId) => { setShowAiSettings(false); void openCopyNavigationItem(copyId); }}
      />}
      {interfaceMode === 'teacher' && !currentBackgroundJobId && !isFinalized && !showAiSettings && (
        !foregroundDraft.ready
          ? <p role="status" className="copy-overview-notice">Chargement de vos copies conservées localement…</p>
          : foregroundDraft.error
            ? <div role="alert" className="copy-overview-notice">
                {foregroundDraft.error}
                <button type="button" className="secondary-button" onClick={foregroundDraft.retry}>Réessayer la sauvegarde</button>
              </div>
            : images.length > 0
              ? <p role="status" className="copy-overview-notice">
                  {foregroundDraft.status === 'saved'
                    ? 'Copie sauvegardée sur cet appareil · elle reste disponible après une erreur ou un rafraîchissement.'
                    : 'Enregistrement local de la copie en cours…'}
                </p>
              : null
      )}
      {interfaceMode === 'teacher' && isScientificDiagramAssignment && teacherStep !== 'rubric' && teacherStep !== 'details' && !showAiSettings && <DiagramRubricQuickAccess
        rubric={rubric}
        maximumPoints={validation.maximumPoints}
        issue={diagramIssue}
        editDisabled={isAnalyzing}
        onEdit={() => { restoreCurrentAssignmentSettings(); setShowAiSettings(false); setTeacherStep('rubric'); }}
      />}
      {interfaceMode === 'observability' && <ObservabilityDashboard records={observabilityRecords} storageDiagnosticsService={storageDiagnosticsService} onManageEvaluations={() => { setInterfaceMode('diagnostic'); setEvaluationWorkspaceStep('history'); }} onInspectNetworkErrors={() => { setNetworkInitialFilter('error'); setInterfaceMode('debug'); }} benchmarkRows={buildLocalDecisionBenchmark(timingHistory)} />}
      {interfaceMode === 'diagnostic' && <h2 id="evaluation-page-title" className="evaluation-visually-hidden">Laboratoire</h2>}
      {interfaceMode === 'diagnostic' && <nav className="evaluation-step-nav" data-journey={evaluationJourney} aria-label="Espaces de l’évaluation">
        {visibility.radar && <button type="button" className={dashboardOpen ? 'is-active' : ''} aria-current={dashboardOpen ? 'page' : undefined} onClick={() => { setDashboardModel(restoredModelId()); setEvaluationWorkspaceStep('dashboard'); }}><strong>Radars</strong></button>}
        <button type="button" className={evaluationWorkspaceStep === 'configuration' && (evaluationJourney !== 'diagrams' || diagramLabView === 'protocols') && (evaluationJourney !== 'biology' || !biologyRadarOpen) ? 'is-active' : ''} aria-current={evaluationWorkspaceStep === 'configuration' && (evaluationJourney !== 'diagrams' || diagramLabView === 'protocols') && (evaluationJourney !== 'biology' || !biologyRadarOpen) ? 'page' : undefined} onClick={() => { setEvaluationWorkspaceStep('configuration'); setDiagramLabView('protocols'); setBiologyRadarOpen(false); }}><strong>Tests</strong></button>
        <button type="button" hidden={evaluationJourney !== 'custom' || (!busy && evaluationWorkspaceStep !== 'execution')} className={evaluationWorkspaceStep === 'execution' ? 'is-active' : ''} aria-current={evaluationWorkspaceStep === 'execution' ? 'page' : undefined} onClick={() => setEvaluationWorkspaceStep('execution')}><strong>Exécution</strong></button>
        <button type="button" hidden={evaluationJourney !== 'custom' || (!modelEvaluationResults.length && evaluationWorkspaceStep !== 'results')} className={evaluationWorkspaceStep === 'results' ? 'is-active' : ''} aria-current={evaluationWorkspaceStep === 'results' ? 'page' : undefined} onClick={() => setEvaluationWorkspaceStep('results')}><strong>Résultats</strong></button>
        <button type="button" className={campaignsOpen ? 'is-active' : ''} aria-current={campaignsOpen ? 'page' : undefined} onClick={() => showCampaigns({})}><strong>Campagnes</strong></button>
        {experimentalLab && <>
          <button type="button" aria-current={evaluationWorkspaceStep === 'experimental' ? 'page' : undefined}
            className={evaluationWorkspaceStep === 'experimental' ? 'is-active' : ''}
            onClick={() => setEvaluationWorkspaceStep('experimental')}><strong>Correction expérimentale</strong></button>
          <button type="button" onClick={() => setEvaluationEditorOpen(true)}><strong>Configurations expertes</strong></button>

        </>}
      </nav>}
      </>}
  </>;
}
