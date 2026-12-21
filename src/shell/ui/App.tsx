import { lazy, Suspense } from 'react';
import { NotebookCopyFrame } from '../../correction/ui/NotebookTabs.tsx';
import { locationOf } from '../../correction/domain/gradebook.ts';
import { ZoomWitnessPanel } from '../../evaluation/ui/components/ZoomWitnessPanel.tsx';
import type { AppServices } from './workspaceTypes.ts';
import { useWorkspaceRoute } from './navigation/useWorkspaceRoute.ts';
import { useCorrectionQueueService } from './series/useCorrectionQueueService.ts';
import { useTeacherWorkspace } from './assignments/useTeacherWorkspace.ts';
import { useTeacherModels } from './configuration/useTeacherModels.ts';
import { useRubricImportState } from './rubric/useRubricImportState.ts';
import { useCorrectionProgress } from './grading/useCorrectionProgress.ts';
import { useModelSettings } from './configuration/useModelSettings.ts';
import { createModelSelection } from './configuration/createModelSelection.ts';
import { useEvaluationWorkspace } from './laboratory/useEvaluationWorkspace.ts';
import { useCopyPages } from './grading/useCopyPages.ts';
import { useQueueWorkspace } from './series/useQueueWorkspace.ts';
import { useRadarHistory } from './laboratory/useRadarHistory.ts';
import { useDiagnosticHistory } from './diagnostics/useDiagnosticHistory.ts';
import { useConnectionForm } from './configuration/useConnectionForm.ts';
import { useCopyReview } from './review/useCopyReview.ts';
import { useCopyAnnotations } from './review/useCopyAnnotations.ts';
import { useCorrectionOverview } from './navigation/useCorrectionOverview.ts';
import { useReviewReadiness } from './review/useReviewReadiness.ts';
import { useModelProfiles } from './configuration/useModelProfiles.ts';
import { useAssignmentPersistence } from './assignments/useAssignmentPersistence.ts';
import { createRubricEditor } from './rubric/createRubricEditor.ts';
import { createCopyImport } from './grading/createCopyImport.ts';
import { createConnectionTest } from './configuration/createConnectionTest.ts';
import { createGradingSession } from './grading/createGradingSession.ts';
import { createEvaluationHistory } from './laboratory/createEvaluationHistory.ts';
import { createModelEvaluation } from './laboratory/createModelEvaluation.ts';
import { createEvaluationMonitor } from './laboratory/createEvaluationMonitor.ts';
import { useLaboratoryCampaigns } from './laboratory/useLaboratoryCampaigns.ts';
import { createDiagnosticReference } from './diagnostics/createDiagnosticReference.ts';
import { createReviewActions } from './review/createReviewActions.ts';
import { createReviewFinalization } from './review/createReviewFinalization.ts';
import { createAssignmentLifecycle } from './assignments/createAssignmentLifecycle.ts';
import { createSeriesIntake } from './series/createSeriesIntake.ts';
import { createQueueViewer } from './series/createQueueViewer.ts';
import { createCopyQueue } from './series/createCopyQueue.ts';
import { useCopyRelease } from './grading/useCopyRelease.ts';
import { createRegrading } from './grading/createRegrading.ts';
import { createSeriesRetries } from './series/createSeriesRetries.ts';
import { createCopyNavigation } from './grading/createCopyNavigation.ts';
import { createArchiveEditor } from './grading/createArchiveEditor.ts';
import { createOperationStop } from './navigation/createOperationStop.ts';
import { useCurrentPage } from './navigation/useCurrentPage.ts';
import { createNotebookReview } from './assignments/createNotebookReview.ts';
import { useBrowserNavigation } from './navigation/useBrowserNavigation.ts';
import { useGradebookView } from './assignments/useGradebookView.ts';
import { createProfileEditor } from './configuration/createProfileEditor.ts';
import { createRubricView } from './rubric/createRubricView.tsx';
import { createNotebookActions } from './assignments/createNotebookActions.tsx';
import { ApplicationHeader } from './navigation/ApplicationHeader.tsx';
import { DiagnosticsNavigation } from './diagnostics/DiagnosticsNavigation.tsx';
import { GradebookWorkspace } from './assignments/GradebookWorkspace.tsx';
import { TeacherSettingsWorkspace } from './configuration/TeacherSettingsWorkspace.tsx';
import { WorkspaceHeading } from './navigation/WorkspaceHeading.tsx';
import { LaboratoryActivity } from './laboratory/LaboratoryActivity.tsx';

import { DiagnosticComparison } from './diagnostics/DiagnosticComparison.tsx';
import { AssignmentOverview } from './assignments/AssignmentOverview.tsx';
import { RubricWorkspace } from './rubric/RubricWorkspace.tsx';
import { CopyIntakeWorkspace } from './series/CopyIntakeWorkspace.tsx';

import { GradingProgress } from './grading/GradingProgress.tsx';
import { ReviewWorkspace } from './review/ReviewWorkspace.tsx';
import { ReviewDialogs } from './review/ReviewDialogs.tsx';
import { WorkspaceDialogs } from './navigation/WorkspaceDialogs.tsx';
import '../../correction/ui/components/TeacherSetup.css';

const LaboratoryConfiguration = lazy(() => import('./laboratory/LaboratoryConfiguration.tsx').then(module => ({ default: module.LaboratoryConfiguration })));
const EvaluationResults = lazy(() => import('./laboratory/EvaluationResults.tsx').then(module => ({ default: module.EvaluationResults })));
const RadarWorkspace = lazy(() => import('./laboratory/RadarWorkspace.tsx').then(module => ({ default: module.RadarWorkspace })));
export function App(props: AppServices) {
  const services = { ...props, evaluationVision: props.evaluationVision ?? {} };
  const workspaceRoute = useWorkspaceRoute({ services });
  const correctionQueueService = useCorrectionQueueService({ services });
  const teacherWorkspace = useTeacherWorkspace({ services, workspaceRoute });
  const teacherModels = useTeacherModels({ services, teacherWorkspace });
  const rubricImportState = useRubricImportState({ workspaceRoute, teacherWorkspace });
  const modelSettings = useModelSettings();
  const copyPages = useCopyPages({ workspaceRoute, teacherWorkspace });
  const correctionProgress = useCorrectionProgress({ workspaceRoute, services, modelSettings, copyPages, teacherWorkspace });
  const modelSelection = createModelSelection({ modelSettings, copyPages });
  const evaluationWorkspace = useEvaluationWorkspace({ modelSettings, workspaceRoute, services });
  const queueWorkspace = useQueueWorkspace({ copyPages, teacherWorkspace, workspaceRoute, correctionQueueService, teacherModels });
  const radarHistory = useRadarHistory({ workspaceRoute, evaluationWorkspace });
  const diagnosticHistory = useDiagnosticHistory({ correctionProgress, evaluationWorkspace });
  const connectionForm = useConnectionForm({ modelSettings, copyPages });
  const copyReview = useCopyReview({
    workspaceRoute, correctionProgress, teacherWorkspace, copyPages, teacherModels, modelSettings,
    queueWorkspace,
  });
  const annotationActions = useCopyAnnotations({
    copyReview, workspaceRoute, queueWorkspace, correctionQueueService, services, teacherWorkspace, copyPages,
  });
  const correctionOverview = useCorrectionOverview({
    teacherWorkspace, workspaceRoute, teacherModels, copyReview, queueWorkspace, copyPages, correctionProgress,
    services,
  });
  const reviewReadiness = useReviewReadiness({
    copyReview, teacherWorkspace, correctionOverview, correctionProgress, copyPages, queueWorkspace,
    workspaceRoute, teacherModels, modelSettings,
  });
  const modelProfiles = useModelProfiles({
    modelSettings, connectionForm, copyPages, teacherModels, workspaceRoute, evaluationWorkspace,
    correctionProgress,
  });
  useAssignmentPersistence({ teacherWorkspace, workspaceRoute, copyReview, rubricImportState, copyPages, services });
  const rubricEditor = createRubricEditor({
    correctionProgress, teacherWorkspace, copyReview, copyPages, rubricImportState, workspaceRoute, services,
    teacherModels,
  });
  const queueViewer = createQueueViewer({
    copyReview, copyPages, queueWorkspace, workspaceRoute, correctionQueueService, services, teacherModels,
    teacherWorkspace, correctionProgress,
  });
  const copyRelease = useCopyRelease({
    queueWorkspace, copyReview, copyPages, correctionProgress, teacherWorkspace, diagnosticHistory,
    rubricImportState, workspaceRoute,
  });
  const archiveEditor = createArchiveEditor({
    services, workspaceRoute, queueWorkspace, teacherWorkspace, copyReview, rubricImportState, copyPages,
    correctionProgress, diagnosticHistory, correctionQueueService, correctionOverview,
  });
  const copyNavigator = createCopyNavigation({
    correctionProgress, copyReview, queueWorkspace, correctionOverview, teacherWorkspace,
    correctionQueueService, diagnosticHistory, copyPages, workspaceRoute, teacherModels, copyRelease,
    rubricImportState, evaluationWorkspace, archiveEditor,
  });
  const copyImport = createCopyImport({
    workspaceRoute, copyReview, services, modelSettings, correctionQueueService, teacherWorkspace,
    teacherModels, copyPages, correctionProgress, correctionOverview, queueViewer, copyNavigator,
    queueWorkspace, annotationActions,
  });
  const connectionTest = createConnectionTest({ connectionForm, correctionProgress, evaluationWorkspace, modelSettings, services });
  const gradingSession = createGradingSession({
    correctionProgress, workspaceRoute, reviewReadiness, teacherModels, teacherWorkspace, modelProfiles,
    modelSettings, copyReview, queueWorkspace, copyPages, evaluationWorkspace, diagnosticHistory,
    correctionQueueService, correctionOverview, services, rubricImportState,
  });
  const evaluationHistory = createEvaluationHistory({
    services, workspaceRoute, evaluationWorkspace, teacherWorkspace, copyPages, rubricImportState,
  });
  const modelEvaluation = createModelEvaluation({
    evaluationWorkspace, teacherWorkspace, copyPages, rubricImportState, modelSettings, workspaceRoute,
    correctionProgress, services, diagnosticHistory, evaluationHistory,
  });
  const evaluationMonitor = createEvaluationMonitor({ evaluationWorkspace, workspaceRoute, teacherWorkspace });
  const laboratoryCampaigns = useLaboratoryCampaigns({
    correctionProgress, modelSettings, evaluationWorkspace, services, modelEvaluation, workspaceRoute,
    diagnosticHistory, evaluationMonitor,
  });
  const diagnosticReference = createDiagnosticReference({ diagnosticHistory, correctionProgress, teacherWorkspace });
  const reviewActions = createReviewActions({ diagnosticHistory, correctionProgress, copyReview });
  const currentPage = useCurrentPage({ teacherWorkspace, workspaceRoute, correctionOverview, evaluationWorkspace });
  const gradebook = useGradebookView({
    teacherWorkspace, teacherModels, workspaceRoute, queueWorkspace, copyReview, services, currentPage,
  });
  const assignmentLifecycle = createAssignmentLifecycle({
    teacherWorkspace, copyPages, copyReview, correctionProgress, queueWorkspace, rubricImportState,
    workspaceRoute, diagnosticHistory, evaluationWorkspace, correctionQueueService, services,
  });
  const notebookReview = createNotebookReview({
    teacherWorkspace, queueWorkspace, copyReview, correctionQueueService, correctionOverview, copyRelease,
    workspaceRoute, gradebook, assignmentLifecycle,
  });
  const reviewFinalization = createReviewFinalization({
    copyReview, reviewActions, correctionOverview, teacherWorkspace, reviewReadiness, workspaceRoute,
    queueWorkspace, correctionProgress, diagnosticHistory, rubricImportState, copyPages, services,
    correctionQueueService, notebookReview, copyNavigator,
  });
  const seriesIntake = createSeriesIntake({
    teacherWorkspace, teacherModels, correctionProgress, queueWorkspace, correctionOverview, workspaceRoute,
    copyPages, services, rubricImportState, correctionQueueService, copyReview,
  });
  const queueActions = createCopyQueue({
    teacherWorkspace, teacherModels, copyPages, correctionProgress, copyReview, correctionOverview,
    workspaceRoute, queueWorkspace, rubricImportState, correctionQueueService, copyNavigator,
  });
  const regrading = createRegrading({
    teacherWorkspace, copyReview, rubricImportState, correctionProgress, queueWorkspace, services, copyPages,
    teacherModels, workspaceRoute, correctionQueueService, correctionOverview, copyRelease, copyNavigator,
  });
  const seriesRetries = createSeriesRetries({
    workspaceRoute, teacherWorkspace, copyReview, correctionQueueService, teacherModels, queueWorkspace,
    copyNavigator, correctionOverview,
  });
  const operationStop = createOperationStop({
    copyReview, correctionProgress, correctionQueueService, queueWorkspace, teacherModels, teacherWorkspace,
    workspaceRoute, evaluationWorkspace,
  });
  const browserNavigation = useBrowserNavigation({
    currentPage, workspaceRoute, services, evaluationWorkspace, teacherWorkspace, assignmentLifecycle,
    copyNavigator, archiveEditor, correctionProgress, correctionOverview, queueWorkspace, copyReview,
    copyPages,
  });
  const profileEditor = createProfileEditor({
    modelSelection, modelSettings, copyPages, modelProfiles, correctionProgress, evaluationWorkspace,
    connectionForm, connectionTest,
  });
  const rubricView = createRubricView({
    workspaceRoute, teacherWorkspace, correctionProgress, correctionOverview, rubricImportState, gradebook,
    services, copyReview, queueWorkspace, regrading, rubricEditor, teacherModels, modelSettings, copyPages,
  });
  const notebookControls = createNotebookActions({
    correctionOverview, workspaceRoute, gradebook, teacherWorkspace, rubricView, currentPage,
    evaluationMonitor, operationStop, correctionProgress,
  });

  const {
    showAiSettings, teacherStep, assessmentDate, classLabel, educationLevel, assessmentType, assignmentTitle,
    savingNotebookDraft, setShowAiSettings,
  } = teacherWorkspace;
  const { interfaceMode } = workspaceRoute;
  const { showingAssignmentLanding } = currentPage;
  const {
    notebookWorkspace, notebookDetail, notebookOverview, notebookActions, compactNotebook,
  } = notebookControls;
  const { showingWorkspaceContent } = gradebook;
  const { compactReview } = correctionOverview;
  const { isPreparingSeriesCopies } = queueWorkspace;
  const { isAnalyzing, busy } = correctionProgress;
  const { leaveNotebookReview } = notebookReview;
  const {
    aiModelProfiles, endpoint, apiCompatible, apiKey, analysisModel, analysisThinking, analysisReasoningEffort,
    omitReasoningParameter, gradingOutputTokens, analysisTemperature, analysisTopP, smartZoomBudget,
  } = modelSettings;
  const {
    pilotBusy, radarAutoBusy, evaluationJourney, diagramLabView, evaluationWorkspaceStep,
  } = evaluationWorkspace;

  return (
    <main className={showAiSettings ? 'app-shell global-ai-settings-shell' : interfaceMode === 'teacher' ? `app-shell teacher-flow-shell${showingAssignmentLanding || notebookWorkspace ? ' teacher-assignments-home' : ''}` : interfaceMode === 'diagnostic' ? 'app-shell evaluation-workspace-shell ai-tools-view' : 'app-shell ai-tools-view'}>
      <ApplicationHeader
        notebookControls={notebookControls} workspaceRoute={workspaceRoute} operationStop={operationStop}
        correctionProgress={correctionProgress} teacherWorkspace={teacherWorkspace}
        copyNavigator={copyNavigator} copyReview={copyReview} copyPages={copyPages}
        evaluationWorkspace={evaluationWorkspace} correctionOverview={correctionOverview}
      />

      <DiagnosticsNavigation
        teacherWorkspace={teacherWorkspace} workspaceRoute={workspaceRoute}
        diagnosticHistory={diagnosticHistory} correctionOverview={correctionOverview}
        evaluationWorkspace={evaluationWorkspace} operationStop={operationStop}
        correctionProgress={correctionProgress}
      />
      <GradebookWorkspace
        services={services} gradebook={gradebook} teacherWorkspace={teacherWorkspace}
        correctionProgress={correctionProgress} copyRelease={copyRelease}
        assignmentLifecycle={assignmentLifecycle} copyPages={copyPages} copyReview={copyReview}
        archiveEditor={archiveEditor} notebookControls={notebookControls} notebookReview={notebookReview}
        workspaceRoute={workspaceRoute} currentPage={currentPage} queueWorkspace={queueWorkspace}
      />

      <TeacherSettingsWorkspace
        teacherWorkspace={teacherWorkspace} currentPage={currentPage} teacherModels={teacherModels}
        services={services} gradebook={gradebook}
      />

      <div hidden={!showingWorkspaceContent} className={notebookDetail ? (compactReview ? 'compact-review' : undefined) : notebookOverview ? undefined : interfaceMode === 'teacher' ? 'teacher-content-column' + (compactReview ? ' compact-review' : '') : 'diagnostic-content-column'}>
      <NotebookCopyFrame active={notebookDetail}
        activeTab={teacherStep === 'rubric' ? 'rubric' : 'entry'}
        context={notebookDetail ? locationOf({ assessmentDate, classLabel, educationLevel, assessmentType }) : undefined}
        actions={notebookActions} title={assignmentTitle} busy={isPreparingSeriesCopies || isAnalyzing || savingNotebookDraft}
        onReturn={() => void leaveNotebookReview('home')}
        onEntry={() => void leaveNotebookReview()}
        onStats={() => void leaveNotebookReview(true)}
        onRubric={() => void leaveNotebookReview('rubric')}
        onCopies={() => void leaveNotebookReview('copies')}
        onSettings={() => setShowAiSettings(true)}>
      <WorkspaceHeading
        gradebook={gradebook} workspaceRoute={workspaceRoute}
        correctionOverview={correctionOverview} rubricView={rubricView} notebookControls={notebookControls}
        correctionProgress={correctionProgress} queueWorkspace={queueWorkspace}
        teacherWorkspace={teacherWorkspace} notebookReview={notebookReview} copyReview={copyReview}
        reviewReadiness={reviewReadiness} copyRelease={copyRelease} copyNavigator={copyNavigator}
        copyPages={copyPages} diagnosticHistory={diagnosticHistory} services={services}
        evaluationWorkspace={evaluationWorkspace}
      />
      <LaboratoryActivity
        workspaceRoute={workspaceRoute} correctionProgress={correctionProgress} services={services}
        evaluationWorkspace={evaluationWorkspace} modelProfiles={modelProfiles} copyPages={copyPages}
        correctionOverview={correctionOverview} modelSettings={modelSettings} gradebook={gradebook}
        copyReview={copyReview} annotationActions={annotationActions} operationStop={operationStop}
        evaluationMonitor={evaluationMonitor} laboratoryCampaigns={laboratoryCampaigns}
      />
      {(browserNavigation.showingLabConfiguration || browserNavigation.keepingScientificCampaign) && <Suspense fallback={<p role="status">Chargement…</p>}>
      <LaboratoryConfiguration
        browserNavigation={browserNavigation} evaluationWorkspace={evaluationWorkspace}
        operationStop={operationStop} correctionProgress={correctionProgress} modelSettings={modelSettings}
        laboratoryCampaigns={laboratoryCampaigns} services={services} evaluationMonitor={evaluationMonitor}
        workspaceRoute={workspaceRoute} copyPages={copyPages} teacherWorkspace={teacherWorkspace}
      />
      </Suspense>}
      {showingWorkspaceContent && <>
      {(interfaceMode as string) === 'debug' ? <DiagnosticComparison
        workspaceRoute={workspaceRoute} modelSettings={modelSettings} modelProfiles={modelProfiles}
        correctionProgress={correctionProgress} evaluationWorkspace={evaluationWorkspace}
        connectionForm={connectionForm} copyPages={copyPages} modelSelection={modelSelection}
        connectionTest={connectionTest} reviewReadiness={reviewReadiness}
        correctionOverview={correctionOverview} teacherWorkspace={teacherWorkspace}
        queueActions={queueActions} gradingSession={gradingSession} evaluationMonitor={evaluationMonitor}
        diagnosticHistory={diagnosticHistory} diagnosticReference={diagnosticReference}
      /> : (interfaceMode === 'diagnostic' || !showAiSettings) && <>
      <AssignmentOverview
        workspaceRoute={workspaceRoute} teacherWorkspace={teacherWorkspace}
        notebookControls={notebookControls} queueWorkspace={queueWorkspace}
        correctionProgress={correctionProgress} notebookReview={notebookReview} copyRelease={copyRelease}
        correctionOverview={correctionOverview} copyReview={copyReview} regrading={regrading}
        copyPages={copyPages} copyNavigator={copyNavigator} operationStop={operationStop}
        seriesRetries={seriesRetries} queueViewer={queueViewer} archiveEditor={archiveEditor}
        reviewReadiness={reviewReadiness} seriesIntake={seriesIntake} teacherModels={teacherModels}
      />
      <RubricWorkspace
        workspaceRoute={workspaceRoute} teacherWorkspace={teacherWorkspace} rubricView={rubricView}
        gradebook={gradebook} correctionOverview={correctionOverview}
        rubricImportState={rubricImportState} evaluationWorkspace={evaluationWorkspace}
        notebookControls={notebookControls} assignmentLifecycle={assignmentLifecycle} services={services}
        notebookReview={notebookReview} regrading={regrading} rubricEditor={rubricEditor}
        copyReview={copyReview} copyPages={copyPages} correctionProgress={correctionProgress}
      />

      <CopyIntakeWorkspace
        workspaceRoute={workspaceRoute} evaluationWorkspace={evaluationWorkspace}
        teacherWorkspace={teacherWorkspace} queueWorkspace={queueWorkspace} copyPages={copyPages}
        operationStop={operationStop} correctionProgress={correctionProgress} seriesIntake={seriesIntake}
        copyReview={copyReview} correctionQueueService={correctionQueueService}
        teacherModels={teacherModels} seriesRetries={seriesRetries} copyNavigator={copyNavigator}
        queueViewer={queueViewer} reviewReadiness={reviewReadiness} copyImport={copyImport}
        services={services} queueActions={queueActions} reviewFinalization={reviewFinalization}
        correctionOverview={correctionOverview}
      />
      {(interfaceMode === 'diagnostic') && <Suspense fallback={<p role="status">Chargement…</p>}>
      <RadarWorkspace
        workspaceRoute={workspaceRoute} evaluationWorkspace={evaluationWorkspace}
        correctionOverview={correctionOverview} copyPages={copyPages}
        correctionProgress={correctionProgress} modelEvaluation={modelEvaluation}
        modelProfiles={modelProfiles} services={services} teacherModels={teacherModels}
        radarHistory={radarHistory} laboratoryCampaigns={laboratoryCampaigns} modelSettings={modelSettings}
        evaluationHistory={evaluationHistory}
      />
      </Suspense>}
      </>}
      <ZoomWitnessPanel profiles={aiModelProfiles} busy={busy || pilotBusy || radarAutoBusy}
        current={{ endpoint, apiCompatible, apiKey, analysisModel, analysisThinking, analysisReasoningEffort, omitReasoningParameter, gradingOutputTokens, analysisTemperature, analysisTopP, smartZoomBudget }}
        visible={interfaceMode === 'diagnostic' && evaluationJourney === 'diagrams' && diagramLabView === 'protocols' && evaluationWorkspaceStep === 'configuration'} />
      {showingWorkspaceContent && <>
      {(interfaceMode === 'diagnostic') && <Suspense fallback={<p role="status">Chargement…</p>}>
      <EvaluationResults
        workspaceRoute={workspaceRoute} evaluationWorkspace={evaluationWorkspace}
        modelSettings={modelSettings} correctionProgress={correctionProgress}
        laboratoryCampaigns={laboratoryCampaigns} evaluationHistory={evaluationHistory}
        correctionOverview={correctionOverview} copyPages={copyPages} evaluationMonitor={evaluationMonitor}
        modelEvaluation={modelEvaluation} diagnosticHistory={diagnosticHistory} services={services}
        teacherWorkspace={teacherWorkspace}
      />
      </Suspense>}
      <GradingProgress
        workspaceRoute={workspaceRoute} teacherWorkspace={teacherWorkspace} copyReview={copyReview}
        queueWorkspace={queueWorkspace} correctionOverview={correctionOverview}
        correctionProgress={correctionProgress} diagnosticHistory={diagnosticHistory}
        reviewReadiness={reviewReadiness} rubricImportState={rubricImportState} copyPages={copyPages}
        gradingSession={gradingSession} operationStop={operationStop} seriesRetries={seriesRetries}
        archiveEditor={archiveEditor} copyNavigator={copyNavigator}
      />
      <ReviewWorkspace
        copyReview={copyReview} correctionOverview={correctionOverview}
        correctionProgress={correctionProgress} copyPages={copyPages} teacherWorkspace={teacherWorkspace}
        queueWorkspace={queueWorkspace} workspaceRoute={workspaceRoute} reviewReadiness={reviewReadiness}
        reviewFinalization={reviewFinalization} queueViewer={queueViewer}
        annotationActions={annotationActions} services={services} copyImport={copyImport}
        reviewActions={reviewActions} seriesRetries={seriesRetries} modelSettings={modelSettings}
        regrading={regrading} copyNavigator={copyNavigator} rubricImportState={rubricImportState}
      />

      </>}
      <ReviewDialogs
        copyReview={copyReview} correctionOverview={correctionOverview}
        reviewFinalization={reviewFinalization} reviewReadiness={reviewReadiness}
        correctionProgress={correctionProgress} rubricEditor={rubricEditor} copyPages={copyPages}
        copyImport={copyImport} queueWorkspace={queueWorkspace} queueViewer={queueViewer}
      />
      {!compactNotebook && (interfaceMode === 'diagnostic' || !showAiSettings) && <footer><span>Compagnon Correcteur de Devoirs</span><span>Une suggestion d’IA reste une suggestion. <strong>La décision est humaine.</strong></span></footer>}
      </>}
      </NotebookCopyFrame>
      </div>
      <WorkspaceDialogs
        workspaceRoute={workspaceRoute} browserNavigation={browserNavigation}
        notebookControls={notebookControls} teacherWorkspace={teacherWorkspace}
        modelSettings={modelSettings} services={services} teacherModels={teacherModels}
        evaluationWorkspace={evaluationWorkspace} correctionProgress={correctionProgress}
        modelProfiles={modelProfiles} connectionForm={connectionForm} profileEditor={profileEditor}
        assignmentLifecycle={assignmentLifecycle} queueViewer={queueViewer}
      />
    </main>
  );
}
