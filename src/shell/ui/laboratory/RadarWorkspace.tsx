import { lazy, Suspense } from 'react';
import { BiologyTeacherRadar } from '../../../evaluation/ui/components/BiologyTeacherRadar.tsx';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

const EvaluationCampaigns = lazy(() => import('../../../evaluation/ui/components/EvaluationCampaigns.tsx').then(module => ({ default: module.EvaluationCampaigns })));
const EvaluationRadarHome = lazy(() => import('../../../evaluation/ui/components/EvaluationRadarHome.tsx').then(module => ({ default: module.EvaluationRadarHome })));

export function RadarWorkspace({
  workspaceRoute, evaluationWorkspace, correctionOverview, copyPages, correctionProgress, modelEvaluation,
  modelProfiles, services, teacherModels, radarHistory, laboratoryCampaigns, modelSettings,
  evaluationHistory,
}: Pick<WorkspaceBindings,
  'workspaceRoute' | 'evaluationWorkspace' | 'correctionOverview' | 'copyPages' | 'correctionProgress' |
  'modelEvaluation' | 'modelProfiles' | 'services' | 'teacherModels' | 'radarHistory' | 'laboratoryCampaigns' |
  'modelSettings' | 'evaluationHistory'
>) {
  const { interfaceMode, visibility } = workspaceRoute;
  const {
    evaluationWorkspaceStep, evaluationJourney, selectedEvaluationProfileIds, evaluationStageMode,
    setEvaluationWorkspaceStep, savedModelEvaluations, dashboardModel, selectDashboardModel, pilotBusy,
    radarAutoBusy, openCandidateRadar, showCampaigns, setEvaluationJourney, setDiagramLabView,
    methodBatchReturnLab, campaignFilter, setReportId, setSelectedEvaluationHistoryIds,
    setEvaluationHistoryStageFilter, diagramHistoryError, biologyRadarOpen, setEvaluationBiologyScenario,
    setBiologyRadarOpen,
  } = evaluationWorkspace;
  const { validation } = correctionOverview;
  const { images, transcription } = copyPages;
  const { busy, savedDiagramTask } = correctionProgress;
  const { startModelEvaluation } = modelEvaluation;
  const { biologyProfileSelection } = modelProfiles;
  const { radarPromotions, publishedExecutionProfiles, experimentalLab } = services;
  const { adoptTeacherProfile } = teacherModels;
  const { dashboardEntries } = radarHistory;
  const {
    biologyRadarHistory, runRadarPlan, evaluateBiologyModel, runRemainingScientificMethods,
    runRemainingBiologyMethods,
  } = laboratoryCampaigns;
  const { aiModelProfiles, setManagingEvaluationProfiles } = modelSettings;
  const { openModelEvaluationHistoryRecord } = evaluationHistory;

  return <>
      {interfaceMode === 'diagnostic' && evaluationWorkspaceStep === 'configuration' && evaluationJourney === 'custom' && <section className="evaluation-launch-panel" aria-label="Lancer l’expérience">
        <div className="evaluation-launch-intro"><p className="eyebrow">PRÊT POUR L’EXPÉRIENCE ?</p><h2>Lancer l’évaluation</h2><p>{!validation.valid ? 'Vérifiez le barème pour continuer.' : !selectedEvaluationProfileIds.length ? 'Sélectionnez au moins une configuration.' : evaluationStageMode !== 'analysis' && !images.length ? 'Ajoutez les pages de la copie à évaluer.' : evaluationStageMode === 'analysis' && !transcription?.trim() ? 'Renseignez la transcription de référence.' : 'Votre jeu d’essai est prêt. Les configurations seront évaluées l’une après l’autre.'}</p></div>
        <div className="evaluation-run-actions evaluation-config-launch"><div><strong>{selectedEvaluationProfileIds.length} configuration(s) sélectionnée(s)</strong><p>Le lancement passera à l’espace Exécution pour afficher la progression en direct.</p></div><button type="button" className="primary-button" disabled={busy || selectedEvaluationProfileIds.length < 1 || (evaluationStageMode === 'analysis' ? !transcription?.trim() : !images.length) || !validation.valid} onClick={() => { setEvaluationWorkspaceStep('execution'); void startModelEvaluation(); }}>{busy ? 'Évaluation locale en cours…' : evaluationStageMode === 'vision' ? (selectedEvaluationProfileIds.length > 1 ? 'Comparer les modèles Vision' : 'Évaluer le modèle Vision') : evaluationStageMode === 'analysis' ? (selectedEvaluationProfileIds.length > 1 ? 'Comparer les modèles d’analyse' : 'Évaluer le modèle d’analyse') : (selectedEvaluationProfileIds.length > 1 ? 'Comparer les configurations' : 'Évaluer cette configuration')}</button></div>
      </section>}
      {interfaceMode === 'diagnostic' && visibility.radar && evaluationWorkspaceStep === 'dashboard' &&
        <Suspense fallback={<p role="status">Chargement…</p>}><EvaluationRadarHome {...biologyProfileSelection} promotions={radarPromotions} activatePromotion={publishedExecutionProfiles ? adoptTeacherProfile : undefined} experimentalLab={experimentalLab} records={savedModelEvaluations} entries={dashboardEntries} history={biologyRadarHistory} profiles={aiModelProfiles}
          model={dashboardModel} choose={selectDashboardModel} busy={busy || pilotBusy || radarAutoBusy}
          manage={() => setManagingEvaluationProfiles(true)} details={(domain, model) => { selectDashboardModel(model); openCandidateRadar(domain); }}
          campaigns={(domain, model, ids) => showCampaigns({ domain, model, ids })}
          openSharedContext={() => {
            setEvaluationJourney('diagrams'); setDiagramLabView('protocols'); setEvaluationWorkspaceStep('configuration');
            requestAnimationFrame(() => {
              const panel = document.getElementById('diagram-multimodal-cache');
              panel?.focus({ preventScroll: true });
              panel?.scrollIntoView({ block: 'start' });
            });
          }}
          runScience={runRadarPlan} runBiology={evaluateBiologyModel}
          runSavedDiagramProfile={experimentalLab ? profile => {
            if (!busy && !pilotBusy && !radarAutoBusy) void savedDiagramTask.start(profile);
          } : undefined}
          runScienceBatch={runRemainingScientificMethods} runBiologyBatch={runRemainingBiologyMethods}
          initialLab={methodBatchReturnLab} /></Suspense>}
      {interfaceMode === 'diagnostic' && evaluationWorkspaceStep === 'campaigns' &&
        <Suspense fallback={<p role="status">Chargement…</p>}><EvaluationCampaigns key={JSON.stringify(campaignFilter)} filter={campaignFilter}
          diagrams={dashboardEntries} biology={biologyRadarHistory} records={savedModelEvaluations}
          onDiagram={id => { setReportId(id); setEvaluationJourney('diagrams'); setDiagramLabView('history'); setEvaluationWorkspaceStep('configuration'); }}
          onCustom={id => { setEvaluationJourney('custom'); const record = savedModelEvaluations.find(item => item.id === id); if (record) { openModelEvaluationHistoryRecord(record); return; } setSelectedEvaluationHistoryIds([]); setEvaluationHistoryStageFilter('all'); setEvaluationWorkspaceStep('history'); }} /></Suspense>}
      {interfaceMode === 'diagnostic' && ['dashboard','campaigns'].includes(evaluationWorkspaceStep) && diagramHistoryError && <p role="alert">{diagramHistoryError}</p>}
      {interfaceMode === 'diagnostic' && visibility.radar && evaluationJourney === 'biology' && biologyRadarOpen && evaluationWorkspaceStep === 'configuration' &&
        <div id="evaluation-biology-radar"><BiologyTeacherRadar {...biologyProfileSelection}
          initialModel={dashboardModel} onModelChange={selectDashboardModel} history={biologyRadarHistory} profiles={aiModelProfiles} busy={busy || pilotBusy}
          onEvaluate={evaluateBiologyModel}
          onShowTests={(scenario) => {
            setEvaluationBiologyScenario(scenario);
            setBiologyRadarOpen(false);
          }} /></div>}
  </>;
}
