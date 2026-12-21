import { ExperimentalCorrectionPanel } from '../../../evaluation/ui/components/ExperimentalCorrectionPanel.tsx';
import { SavedDiagramEvaluationReport } from '../../../evaluation/ui/components/SavedDiagramEvaluation.tsx';
import { DiagramConcurrencyPanel } from '../../../evaluation/ui/components/DiagramConcurrencyPanel.tsx';
import { RadarBatteryContext } from '../../../evaluation/ui/components/RadarBatteryContext.tsx';
import { EvaluationIssueButton } from '../../../evaluation/ui/components/EvaluationIssueButton.tsx';
import { buildEvaluationIssueReport } from '../../../evaluation/domain/evaluationIssueReport.ts';
import { CopyAnnotationLab } from '../../../correction/ui/components/CopyAnnotationLab.tsx';
import { ResponsesCompatibilityPanel } from '../../../evaluation/ui/components/ResponsesCompatibilityPanel.tsx';
import { Button } from '../../../shared/ui/design-system/index.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function LaboratoryActivity({
  workspaceRoute, correctionProgress, services, evaluationWorkspace, modelProfiles, copyPages,
  correctionOverview, modelSettings, gradebook, copyReview, annotationActions, operationStop,
  evaluationMonitor, laboratoryCampaigns,
}: Pick<WorkspaceBindings,
  'workspaceRoute' | 'correctionProgress' | 'services' | 'evaluationWorkspace' | 'modelProfiles' | 'copyPages' |
  'correctionOverview' | 'modelSettings' | 'gradebook' | 'copyReview' | 'annotationActions' | 'operationStop' |
  'evaluationMonitor' | 'laboratoryCampaigns'
>) {
  const { inLaboratory, visibility, setInterfaceMode, interfaceMode } = workspaceRoute;
  const { savedDiagramTask, isAnalyzing, busy, setBenchmarkRunning } = correctionProgress;
  const { experimentalLab, service, diagramAnalysisService } = services;
  const {
    evaluationWorkspaceStep, pilotBusy, radarAutoBusy, setEvaluationEditorOpen, evaluationJourney,
    diagramLabView, evaluationActivity, diagramProtocolProgress, pilotMessage, evaluationProgress,
    evaluationCriterion, radarBattery, setEvaluationActivity,
  } = evaluationWorkspace;
  const { currentAiConfiguration } = modelProfiles;
  const { teacherImages } = copyPages;
  const { setNetworkInitialFilter } = correctionOverview;
  const {
    aiModelProfiles, setVerifiedSharedContext, endpoint, apiCompatible, apiKey, analysisModel,
    gradingOutputTokens, analysisTemperature, analysisTopP,
  } = modelSettings;
  const { showingWorkspaceContent } = gradebook;
  const { annotationLab, annotationLabResult } = copyReview;
  const { startCopyAnnotationLab } = annotationActions;
  const { showingBiologyRunMonitor } = operationStop;
  const { showEvaluationActivity, cancelModelEvaluation } = evaluationMonitor;
  const { stopPilotProtocol, biologyRadarHistory } = laboratoryCampaigns;

  return <>
      {inLaboratory && <SavedDiagramEvaluationReport task={savedDiagramTask} />}
      {experimentalLab && <ExperimentalCorrectionPanel
        view={inLaboratory && evaluationWorkspaceStep === 'experimental' ? evaluationWorkspaceStep : undefined}
        repository={experimentalLab} service={service} classifier={diagramAnalysisService}
        configuration={currentAiConfiguration} teacherImages={teacherImages}
        otherRunActive={isAnalyzing || busy || pilotBusy || radarAutoBusy}
        onConfigure={() => setEvaluationEditorOpen(true)}
        onInspect={visibility.observability ? () => { setNetworkInitialFilter('all'); setInterfaceMode('debug'); } : undefined}
      />}
      <DiagramConcurrencyPanel probeVisualLogprobs={service.probeVisualLogprobs?.bind(service)} probeVisualChoice={service.probeVisualChoice?.bind(service)} setRunning={setBenchmarkRunning} profiles={aiModelProfiles}
        onSharedContextVerification={(configuration, passed) => setVerifiedSharedContext(passed ? {
          endpoint: configuration.endpoint, apiKey: configuration.apiKey, analysisModel: configuration.analysisModel,
        } : undefined)} busy={busy || pilotBusy || radarAutoBusy}
        provider={settings => service.createProvider(settings)} prepare={files => service.prepareFiles(files)}
        visible={interfaceMode === 'diagnostic' && evaluationJourney === 'diagrams' && diagramLabView === 'protocols' && evaluationWorkspaceStep === 'configuration'} />
      <ResponsesCompatibilityPanel profiles={aiModelProfiles} evaluationOpen={interfaceMode === 'diagnostic'} busy={busy || pilotBusy || radarAutoBusy}
        current={{ endpoint, apiCompatible, apiKey, analysisModel, gradingOutputTokens, analysisTemperature, analysisTopP }}
        visible={interfaceMode === 'diagnostic' && evaluationJourney === 'diagrams' && diagramLabView === 'protocols' && evaluationWorkspaceStep === 'configuration'} />
      {showingWorkspaceContent && <>
      {interfaceMode === 'diagnostic' && evaluationWorkspaceStep === 'configuration' && service.generateCopyAnnotations && <CopyAnnotationLab
        state={annotationLab.state} result={annotationLabResult} onGenerate={startCopyAnnotationLab} onStop={annotationLab.cancel}
      />}
      {interfaceMode === 'diagnostic' && evaluationActivity && !showingBiologyRunMonitor && <section className={`evaluation-activity-banner is-${evaluationActivity.status}`}
        role="status" aria-live="polite" aria-label="Dernière expérience lancée">
        <div className="evaluation-activity-main">
          <span className="evaluation-activity-state">
            {evaluationActivity.status === 'running' ? 'TEST EN COURS'
              : evaluationActivity.status === 'completed' ? 'TEST TERMINÉ'
              : evaluationActivity.status === 'partial' ? 'RÉSULTATS PARTIELS'
              : evaluationActivity.status === 'cancelled' ? 'TEST INTERROMPU' : 'TEST EN ÉCHEC'}
          </span>
          <strong>{evaluationActivity.title}</strong>
          <p>{evaluationActivity.status === 'running'
            ? evaluationActivity.error || (evaluationActivity.journey === 'diagrams'
              ? diagramProtocolProgress || 'Préparation du protocole…'
              : evaluationActivity.journey === 'biology'
                ? (pilotMessage || 'Préparation du protocole…') + (evaluationProgress?.currentConfiguration ? ' · Modèle : ' + evaluationProgress.currentConfiguration.name : '') + (evaluationCriterion ? ' · ' + evaluationCriterion : '')
                : evaluationProgress?.currentConfiguration
                  ? `${evaluationProgress.currentConfiguration.name} · ${evaluationProgress.currentStage === 'analysis' ? 'Analyse' : evaluationProgress.currentStage === 'reading' ? 'Lecture Vision' : 'Préparation'} · ${evaluationProgress.completedSteps}/${evaluationProgress.totalSteps} étapes`
                  : 'Préparation du modèle et des données…')
            : evaluationActivity.error || (evaluationActivity.status === 'completed'
              ? 'Les résultats de cette expérience sont prêts à consulter.'
              : 'Les passages déjà terminés peuvent rester disponibles dans le protocole.')}</p>
          {evaluationActivity.journey === 'diagrams' && (radarBattery || evaluationActivity.radarBattery) &&
            <RadarBatteryContext execution={(radarBattery || evaluationActivity.radarBattery)!} />}
          <small>{evaluationActivity.profiles}</small>
        </div>
        <div className="evaluation-activity-actions">
          <button type="button" className="primary-button" onClick={showEvaluationActivity}>
            {evaluationActivity.status === 'running' ? 'Suivre ce test'
              : evaluationActivity.journey === 'diagrams' && evaluationActivity.campaignId
                ? 'Voir le bilan de cette campagne'
                : evaluationActivity.status === 'completed' ? 'Voir les résultats' : 'Consulter ce test'}
          </button>
          {evaluationActivity.status === 'running' && <Button variant="secondary" onClick={evaluationActivity.journey === 'custom' ? cancelModelEvaluation : stopPilotProtocol}>Arrêter maintenant</Button>}
          {evaluationActivity.status !== 'running' && <button type="button" className="evaluation-activity-dismiss" aria-label="Masquer le bandeau" title="Masquer le bandeau" onClick={() => setEvaluationActivity(null)}>×</button>}
          {(evaluationActivity.status === 'failed' || evaluationActivity.status === 'partial') && <EvaluationIssueButton makeReport={() => buildEvaluationIssueReport({
            journey: evaluationActivity.journey, status: evaluationActivity.status,
            model: evaluationActivity.profiles, campaignId: evaluationActivity.campaignId,
            message: evaluationActivity.error,
            observations: evaluationActivity.campaignId
              ? biologyRadarHistory.filter((item) => item.campaignId === evaluationActivity.campaignId) : [],
          })} />}
        </div>
      </section>}
      </>}
  </>;
}
