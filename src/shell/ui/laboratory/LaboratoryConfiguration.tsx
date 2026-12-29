import { scienceMethods } from '../../../evaluation/domain/radarTimeline.ts';
import { describeRadarBattery } from '../../../evaluation/domain/radarBatteryExecution.ts';
import { pushAppNotification } from '../../../shared/domain/appNotifications.ts';
import { LocalScanProbe } from '../../../evaluation/ui/components/LocalScanProbe.tsx';
import { LocalJsonProbe } from '../../../evaluation/ui/components/LocalJsonProbe.tsx';
import { LocalWhisperProbe } from '../../../evaluation/ui/components/LocalWhisperProbe.tsx';
import { ContinuityScanProbe } from '../../../evaluation/ui/components/ContinuityScanProbe.tsx';
import { EvaluationJourneyPicker } from '../../../evaluation/ui/components/EvaluationJourneyPicker.tsx';
import { QuestionScopePreview } from '../../../correction/ui/components/QuestionContractEditor.tsx';
import { lazy, Suspense } from 'react';
import { ScientificDiagramProtocolPanel } from '../../../evaluation/ui/components/ScientificDiagramProtocolPanel.tsx';
import { radarEvaluationOutcome, RADAR_TEST_PROTOCOL_NAMES } from '../../../evaluation/domain/diagramLabRadarLaunch.ts';
import { scopeRadarEntries } from '../../../evaluation/domain/radarConfigurations.ts';
import { Button } from '../../../shared/ui/design-system/index.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

const PilotEvaluationPanel = lazy(() => import('../../../evaluation/ui/components/PilotEvaluationPanel.tsx').then(module => ({ default: module.PilotEvaluationPanel })));

export function LaboratoryConfiguration({
  browserNavigation, evaluationWorkspace, operationStop, correctionProgress, modelSettings,
  laboratoryCampaigns, services, evaluationMonitor, workspaceRoute, copyPages, teacherWorkspace,
}: Pick<WorkspaceBindings,
  'browserNavigation' | 'evaluationWorkspace' | 'operationStop' | 'correctionProgress' | 'modelSettings' |
  'laboratoryCampaigns' | 'services' | 'evaluationMonitor' | 'workspaceRoute' | 'copyPages' | 'teacherWorkspace'
>) {
  const { showingLabConfiguration, keepingScientificCampaign } = browserNavigation;
  const {
    evaluationJourney, pilotBusy, setEvaluationJourney, setDiagramLabView, selectedEvaluationProfiles,
    methodBatchProgress, diagramProtocolProgress, evaluationAbortController, setPilotBusy,
    diagramProtocolReport, diagramFixtureReport, diagramSensitivityReport, diagramBlindGraphReport,
    setDiagramProtocolReport, setDiagramFixtureReport, setDiagramSensitivityReport, setDiagramBlindGraphReport,
    radarAutoRequest, setRadarAutoRequest, radarTrial, setRadarAutoBusy, radarBatteryRef, setRadarBattery,
    scienceMethodQueue, methodBatchStopped, pilotStopRef, evaluationCancelledRef, setMethodBatchProgress,
    setSelectedEvaluationProfileIds, radarAutoSequence, setMethodBatchReturnLab, setEvaluationWorkspaceStep,
    setEvaluationActivity, openCandidateRadar, evaluationBiologyScenario, setEvaluationBiologyScenario,
    pilotUploadingCase, pilotCurrentCase, evaluationActivity, pilotMessage, pilotImages, evaluationStageMode,
    setEvaluationStageMode, evaluationVisualDirect, setEvaluationVisualDirect,
  } = evaluationWorkspace;
  const { showingBiologyRunMonitor } = operationStop;
  const { busy } = correctionProgress;
  const { setManagingEvaluationProfiles } = modelSettings;
  const {
    stopPilotProtocol, runScientificDiagramProtocol, runScientificDiagramFixtures,
    runScientificDiagramSensitivity, runScientificDiagramBlindGraph, pilotEnabled, pilotRuns,
    pilotContractRuns, pilotRepeatabilityRuns, pilotRepeatabilityPlanned, pilotRepeatabilitySuite,
    pilotRepeatabilityProgress, pilotConcurrencyRuns, preparePilotProtocol, uploadPilotImages,
    runPilotProtocol, runPilotConcurrencyBenchmark, runPilotQuestionContractBenchmark,
    runPilotRepeatabilityBenchmark, exportPilotReport, copyPilotReport,
  } = laboratoryCampaigns;
  const { service } = services;
  const { followEvaluation } = evaluationMonitor;
  const { diagramArchive, visibility } = workspaceRoute;
  const { transcription, setTranscription } = copyPages;
  const { rubric } = teacherWorkspace;

  return <>
      {(showingLabConfiguration || keepingScientificCampaign) && <section hidden={!showingLabConfiguration} id="evaluation-configurations" className="panel evaluation-config-workspace" data-journey={evaluationJourney} aria-labelledby="evaluation-config-title">
        <h2 id="evaluation-config-title" className="evaluation-visually-hidden">Configurations à évaluer</h2>
        {!showingBiologyRunMonitor && <div className="evaluation-workbench-controls">
        <EvaluationJourneyPicker value={evaluationJourney} disabled={busy || pilotBusy} onChange={(journey) => { try { localStorage.setItem('companion:evaluation-test-family', journey); } catch { /* Session only */ } setEvaluationJourney(journey); if (journey === 'diagrams') setDiagramLabView('protocols'); }} />
        <div className="evaluation-model-brief" role="group" aria-label="Modèles sélectionnés pour les tests">
          <span className="evaluation-model-brief-name">Modèle{selectedEvaluationProfiles.length > 1 ? 's' : ''}</span>
          <strong className="evaluation-model-brief-selected">{selectedEvaluationProfiles.length ? selectedEvaluationProfiles.map((profile) => profile.name).join(' · ') : 'Aucun modèle sélectionné'}</strong>
          <Button variant="secondary" className="evaluation-model-brief-manage" onClick={() => setManagingEvaluationProfiles(true)}>Gérer les configurations</Button>
        </div>
        </div>}
        {showingLabConfiguration && !showingBiologyRunMonitor && <><LocalScanProbe /><ContinuityScanProbe /><LocalWhisperProbe /><LocalJsonProbe /></>}
        <div id="evaluation-diagram-workspace" hidden={evaluationJourney !== 'diagrams'}>
        <a href="#diagram-multimodal-cache" onClick={event => {
          event.preventDefault();
          const panel = document.getElementById('diagram-multimodal-cache');
          panel?.focus({ preventScroll: true });
          panel?.scrollIntoView({ block: 'start' });
        }}>Cache multimodal et contexte partagé</a>
        {methodBatchProgress?.domain === 'diagrams' && <div className="diagram-radar-return-note" role="status">
          <strong>Méthodes restantes : {methodBatchProgress.current}/{methodBatchProgress.total}</strong>
          <span> · {methodBatchProgress.label} · exécution séquentielle, résultats conservés après chaque batterie.</span>
          <Button variant="secondary" onClick={stopPilotProtocol}>Arrêter toutes les méthodes</Button>
        </div>}
        <ScientificDiagramProtocolPanel
          selectedProfiles={selectedEvaluationProfiles} busy={busy || pilotBusy}
          progress={diagramProtocolProgress}
          onPrepareImages={(files) => service.prepareFiles(files)}
          onRun={(request) => followEvaluation({ title: 'Schéma scientifique · essai personnalisé', journey: 'diagrams', targetId: 'evaluation-diagram-personal-results', profiles: selectedEvaluationProfiles.map((profile) => profile.name).join(' · ') }, () => runScientificDiagramProtocol(request))}
          onRunFixtures={(request) => followEvaluation({ title: request.cases.some((item) => item.id === 'D' || item.id === 'E') ? 'Schémas scientifiques · sens des flèches D/E' : 'Schémas scientifiques · qualité graphique A/B/C', journey: 'diagrams', targetId: 'evaluation-diagram-fixture-results', profiles: selectedEvaluationProfiles.map((profile) => profile.name).join(' · ') }, () => runScientificDiagramFixtures(request))}
          onRunSensitivity={(request) => followEvaluation({ title: 'Schémas scientifiques · sensibilité sémantique', journey: 'diagrams', targetId: 'evaluation-diagram-sensitivity-results', profiles: selectedEvaluationProfiles.map((profile) => profile.name).join(' · ') }, () => runScientificDiagramSensitivity(request))}
          onRunBlindGraph={(request) => followEvaluation({ title: 'Schémas scientifiques · graphe de relations', journey: 'diagrams', targetId: 'evaluation-diagram-graph-results', profiles: selectedEvaluationProfiles.map((profile) => profile.name).join(' · ') }, () => runScientificDiagramBlindGraph(request))}
          onStop={stopPilotProtocol}
          onLogprobRunChange={(controller, running) => {
            if (running) {
              evaluationAbortController.current = controller;
              setPilotBusy(true);
            } else if (evaluationAbortController.current === controller) {
              evaluationAbortController.current = null;
              setPilotBusy(false);
            }
          }}
          onManageProfiles={() => setManagingEvaluationProfiles(true)}
          report={diagramProtocolReport}
          fixtureReport={diagramFixtureReport}
          sensitivityReport={diagramSensitivityReport}
          blindGraphReport={diagramBlindGraphReport}
          onClearReport={() => setDiagramProtocolReport(null)}
          onClearFixtureReport={() => setDiagramFixtureReport(null)}
          onClearSensitivityReport={() => setDiagramSensitivityReport(null)}
          onClearBlindGraphReport={() => setDiagramBlindGraphReport(null)}
          autoRequest={radarAutoRequest}
          onAutoRequestConsumed={(id) => setRadarAutoRequest((current) => current?.id === id ? null : current)}
          onAutoBusyChange={(running) => {
            radarTrial.current = running ? radarAutoRequest?.trial ?? null : null;
            setRadarAutoBusy(running);
            if (!running) {
              radarBatteryRef.current = null;
              setRadarBattery(null);
              const queue = scienceMethodQueue.current;
              if (queue) {
                if (methodBatchStopped.current || pilotStopRef.current || evaluationCancelledRef.current) {
                  scienceMethodQueue.current = null;
                  setMethodBatchProgress(null);
                } else {
                  const next = queue.remaining.shift();
                  if (next) {
                    const execution = describeRadarBattery(next, 0);
                    radarBatteryRef.current = execution;
                    setRadarBattery(execution);
                    setSelectedEvaluationProfileIds([next.profileId]);
                    setRadarAutoRequest({...next, id: ++radarAutoSequence.current});
                    setMethodBatchProgress({domain: 'diagrams', current: queue.total - queue.remaining.length,
                      total: queue.total, label: next.trial ? scienceMethods[next.trial.method].label : next.profileName});
                  } else {
                    scienceMethodQueue.current = null;
                    setMethodBatchProgress(null);
                    setMethodBatchReturnLab('diagrams');
                    setEvaluationWorkspaceStep('dashboard');
                    if (queue.failures) pushAppNotification({title: 'Méthodes scientifiques partielles',
                      message: queue.failures + ' campagne(s) ont des batteries incomplètes. Consultez les résultats.',
                      kind: 'warning', target: 'evaluation', journey: 'diagrams'});
                  }
                }
              }
            }
          }}
          onAutoStepChange={(request, index) => {
            const execution = describeRadarBattery(request, index);
            radarBatteryRef.current = execution;
            setRadarBattery(execution);
            setEvaluationActivity((current) => current?.journey === 'diagrams' && current.status === 'running'
              ? { ...current, radarBattery: execution } : current);
          }}
          onAutoWasStopped={() => pilotStopRef.current || evaluationCancelledRef.current}
          onAutoEvaluationFinished={async (request, steps) => {
            const failed = steps.filter((step) => !step.complete)
              .map((step) => RADAR_TEST_PROTOCOL_NAMES[step.protocol]);
            if (scienceMethodQueue.current && failed.length) scienceMethodQueue.current.failures++;
            const batteryStatus = failed.length
              ? 'Batteries incomplètes : ' + failed.join(', ') + '. '
              : '';
            if (request.trial?.comparisonId) {
              return batteryStatus + 'Passages A/B/C terminés pour ' + request.profileName +
                '. Consultez les notes et les échecs dans le benchmark contrôlé.';
            }
            if (!request.modelId) {
              return batteryStatus + 'Batteries exécutées pour ' + request.profileName +
                '. Consultez le radar pour vérifier les mesures.';
            }
            // Each runner has awaited its archive write; never derive completion
            // from the number of API calls or a notification saying "terminé".
            const archived = await diagramArchive.list();
            const scope = scopeRadarEntries(request.trial ? archived.filter(entry => entry.trial?.id === request.trial!.id) : archived, request.profileId);
            const outcome = radarEvaluationOutcome(scope, request.modelId, true);
            if (!outcome.complete && scienceMethodQueue.current && !failed.length) scienceMethodQueue.current.failures++;
            if (outcome.complete) return batteryStatus + 'Radar complet pour ' + request.profileName +
              ' : 7/7 caractéristiques mesurées.';
            return batteryStatus + 'Évaluation partielle pour ' + request.profileName + ' : ' +
              outcome.measured + '/7 caractéristiques mesurées. Restent à mesurer : ' +
              outcome.missing.map((axis) => axis.label + ' (' + axis.reason + ')').join(' ; ') +
              '. Consultez les campagnes pour comprendre les échecs ou les décisions indéterminées.';
          }}
          onOpenRadar={visibility.radar ? () => openCandidateRadar('diagrams') : undefined}
        />
        </div>
        <div id="evaluation-biology-workspace" hidden={evaluationJourney !== 'biology'}>
        {methodBatchProgress?.domain === 'biology' && <div className="diagram-radar-return-note" role="status">
          <strong>Méthodes restantes : {methodBatchProgress.current}/{methodBatchProgress.total}</strong>
          <span> · {methodBatchProgress.label} · résultats conservés après chaque méthode.</span>
          <Button variant="secondary" onClick={stopPilotProtocol}>Arrêter toutes les méthodes</Button>
        </div>}
        <Suspense fallback={<p role="status">Chargement…</p>}><PilotEvaluationPanel
          selectedScenario={evaluationBiologyScenario} onSelectScenario={setEvaluationBiologyScenario}
          enabled={pilotEnabled} busy={pilotBusy} uploadingCase={pilotUploadingCase} currentCase={pilotCurrentCase}
          automaticRun={evaluationActivity?.status === 'running' && evaluationActivity.title === 'Biologie · évaluation complète du modèle'}
          message={pilotMessage} runs={pilotRuns} contractRuns={pilotContractRuns}
          repeatabilityRuns={pilotRepeatabilityRuns} repeatabilityPlanned={pilotRepeatabilityPlanned} repeatabilitySuite={pilotRepeatabilitySuite}
          repeatabilityProgress={pilotRepeatabilityProgress} concurrencyRuns={pilotConcurrencyRuns}
          imageCounts={Object.fromEntries(Object.entries(pilotImages).map(([caseId, pages]) => [caseId, pages.length]))}
          selectedProfiles={selectedEvaluationProfiles}
          onPrepare={preparePilotProtocol}
          onUpload={(caseId, files) => { void uploadPilotImages(caseId, files); }}
          onRun={(mode) => { void followEvaluation({
            title: 'Biologie · ' + (mode === 'vision' ? '3 lectures Vision' : mode === 'analysis' ? '3 analyses' : '3 parcours complets'),
            journey: 'biology', scenario: 'copies', targetId: 'evaluation-biology-copy-results', profiles: selectedEvaluationProfiles.map((profile) => profile.name).join(' · '),
          }, () => runPilotProtocol(mode)); }}
          onRunConcurrency={(caseId) => { void followEvaluation({
            title: 'Biologie · benchmark CPU · copie ' + caseId,
            journey: 'biology', scenario: 'copies', targetId: 'evaluation-biology-cpu-results', profiles: selectedEvaluationProfiles.map((profile) => profile.name).join(' · '),
          }, () => runPilotConcurrencyBenchmark(caseId)); }}
          onRunContracts={() => { void followEvaluation({
            title: 'Biologie · comparaison standard / variante B',
            journey: 'biology', scenario: 'contracts', targetId: 'evaluation-biology-contract-results', profiles: selectedEvaluationProfiles.map((profile) => profile.name).join(' · '),
          }, runPilotQuestionContractBenchmark); }}
          onRunRepeatability={(count, suite) => { void followEvaluation({
            title: 'Biologie · répétabilité ' + count + ' passages · ' + (suite === 'paired' ? 'paires A/H/I' : suite === 'stress' ? 'robustesse' : 'référence'),
            journey: 'biology', scenario: 'repeatability', targetId: 'evaluation-biology-repeatability-results', profiles: selectedEvaluationProfiles.map((profile) => profile.name).join(' · '),
          }, () => runPilotRepeatabilityBenchmark(count, suite)); }}
          onStop={stopPilotProtocol} onExport={exportPilotReport}
          onCopy={() => { void copyPilotReport(); }}
        /></Suspense>
        </div>
        <div hidden={evaluationJourney !== 'custom'}>
        <div className="evaluation-stage-picker" role="group" aria-label="Type d’évaluation">
          <button type="button" className={evaluationStageMode === 'vision' ? 'is-active' : ''} aria-pressed={evaluationStageMode === 'vision'} title="Comparer les transcriptions des images sans notation" disabled={busy || pilotBusy} onClick={() => setEvaluationStageMode('vision')}><strong>Vision seule</strong></button>
          <button type="button" className={evaluationStageMode === 'analysis' ? 'is-active' : ''} aria-pressed={evaluationStageMode === 'analysis'} title="Comparer la notation sur une transcription de référence" disabled={busy || pilotBusy} onClick={() => setEvaluationStageMode('analysis')}><strong>Analyse seule</strong></button>
          <button type="button" className={evaluationStageMode === 'integrated' ? 'is-active' : ''} aria-pressed={evaluationStageMode === 'integrated'} title="Mesurer le pipeline complet de lecture et de notation" disabled={busy || pilotBusy} onClick={() => setEvaluationStageMode('integrated')}><strong>Parcours complet</strong></button>
        </div>
        <p className="evaluation-stage-guidance" role="status">{evaluationStageMode === 'vision' ? 'Seul le modèle Vision est sollicité. Les transcriptions obtenues sont comparables entre profils et restent disponibles pour une validation humaine.' : evaluationStageMode === 'analysis' ? 'La transcription courante est réutilisée à l’identique pour chaque profil : aucune image n’est renvoyée au modèle Vision.' : evaluationVisualDirect ? 'D1/D3 : décisions directement depuis les photos, sans OCR. Les autres profils suivent Vision puis Analyse et servent de référence.' : 'Chaque profil exécute les deux étapes successivement. Ce mode mesure aussi le temps total du parcours.'}</p>
        {evaluationStageMode === 'integrated' && <label className="analysis-thinking-option evaluation-thinking-option" htmlFor="evaluation-visual-proof"><input id="evaluation-visual-proof" type="checkbox" checked={evaluationVisualDirect} disabled={busy} onChange={(event) => setEvaluationVisualDirect(event.target.checked)} /><span><strong>Tester la décision directement sur les images avec System One</strong><small>Les modèles décisionnels compatibles reçoivent la même photo que les modèles génératifs pour comparer leurs observations. Utilisez un profil LM Studio local.</small></span></label>}
        {evaluationStageMode === 'analysis' && <section className="evaluation-analysis-reference" aria-labelledby="evaluation-analysis-reference-title">
          <div><p className="eyebrow">SOURCE DE RÉFÉRENCE</p><h3 id="evaluation-analysis-reference-title">Transcription à noter</h3><p>Vérifiez et corrigez le texte une fois pour toutes : chaque modèle d’analyse recevra exactement cette même transcription, sans nouvelle lecture d’image.</p></div>
          <textarea aria-label="Transcription de référence pour l’évaluation de l’analyse" rows={8} value={transcription ?? ''} onChange={(event) => setTranscription(event.target.value)} placeholder="Lancez d’abord une évaluation Vision, ou collez ici une transcription déjà vérifiée…" />
          <QuestionScopePreview criteria={rubric.criteria} transcription={transcription ?? ''} />
          <p className="evaluation-reference-meta">{transcription?.trim() ? `${transcription.trim().split(/\s+/).filter(Boolean).length} mots dans la transcription de référence` : 'Aucune transcription de référence pour le moment'}</p>
        </section>}
        </div>
      </section>}
  </>;
}
