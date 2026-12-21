import { CorrectionExecutionDetails } from '../../../correction/ui/components/CorrectionExecutionDetails.tsx';
import { DesignSystemSelect } from '../../../shared/ui/components/DesignSystemSelect.tsx';
import { sumReportedProviderDurationForRuns } from '../../../evaluation/domain/modelEvaluation.ts';
import type { DiagnosticStrategy } from '../../../correction/ports/aiProvider.ts';
import { buildDiagnosticScore } from '../../../evaluation/domain/diagnosticScore.ts';
import { compareWithDiagnosticReference, validateDiagnosticReference } from '../../../evaluation/domain/diagnosticReference.ts';
import { compareDiagnosticProposals } from '../../../evaluation/domain/diagnosticComparison.ts';
import { Button, StatusNotice } from '../../../shared/ui/design-system/index.ts';
import {
  type TimingRecord, timingHistoryKey, groupDiagnosticUsage, formatModelTime, formatTokenCount,
  diagnosticStageLabel, formatElapsed, safeDiagnosticProposal,
} from './diagnosticTimings.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function DiagnosticComparison({
  workspaceRoute, modelSettings, modelProfiles, correctionProgress, evaluationWorkspace, connectionForm,
  copyPages, modelSelection, connectionTest, reviewReadiness, correctionOverview, teacherWorkspace,
  queueActions, gradingSession, evaluationMonitor, diagnosticHistory, diagnosticReference,
}: Pick<WorkspaceBindings,
  'workspaceRoute' | 'modelSettings' | 'modelProfiles' | 'correctionProgress' | 'evaluationWorkspace' |
  'connectionForm' | 'copyPages' | 'modelSelection' | 'connectionTest' | 'reviewReadiness' | 'correctionOverview' |
  'teacherWorkspace' | 'queueActions' | 'gradingSession' | 'evaluationMonitor' | 'diagnosticHistory' |
  'diagnosticReference'
>) {
  const { interfaceMode } = workspaceRoute;
  const {
    selectedAiModelProfileId, aiModelProfiles, setAiModelProfileName, setSelectedAiModelProfileId,
    aiModelProfileName, setPendingAiProfileRemoval, setManagingAiProfiles, aiModelProfileMessage,
    aiModelProfileTone, endpoint, availableModels, visionModel, setVisionModel, analysisModel,
    diagnosticStrategy, setDiagnosticStrategy, secondAnalysisModel, setSecondAnalysisModel, arbitratorModel,
    setArbitratorModel, criterionByCriterion, correctionMethod, setCriterionByCriterion, analysisThinking,
    setAnalysisThinking,
  } = modelSettings;
  const { applyAiModelProfile, saveAiModelProfile } = modelProfiles;
  const { busy, timingHistory, setTimingHistory } = correctionProgress;
  const { pilotBusy, diagnosticRuns, modelEvaluationResults, evaluationStageMode } = evaluationWorkspace;
  const {
    connectingAi, updateAiEndpoint, stopAiConnection, connectionMessage, connectionTone,
  } = connectionForm;
  const { setTranscription, images, transcription } = copyPages;
  const { setAnalysisModel } = modelSelection;
  const { testAiConnection } = connectionTest;
  const { gradingModelsReady, subjectReady } = reviewReadiness;
  const { validation, diagramIssue } = correctionOverview;
  const { isScientificDiagramAssignment, rubric } = teacherWorkspace;
  const { queueCurrentCopy } = queueActions;
  const { gradeCopies } = gradingSession;
  const { cancelModelEvaluation } = evaluationMonitor;
  const {
    streamedOutput, currentTimingRecordId, referenceScoreInputs, setReferenceScoreInputs, referenceMessage,
    setSelectedComparisonIds, selectedComparisonIds,
  } = diagnosticHistory;
  const { saveDiagnosticReference, clearDiagnosticReference } = diagnosticReference;

  return <>
<section className="panel diagnostic-results" aria-labelledby="debug-workspace-title">
        <div className="workspace-heading"><div><p className="eyebrow">OUTILS DE DIAGNOSTIC</p><h2 id="debug-workspace-title">Diagnostic des appels IA</h2><p className="workspace-description">Espace technique séparé : consultez les traces brutes d’une exécution déjà réalisée. Pour créer une expérience ou comparer les résultats, ouvrez le Laboratoire.</p></div></div>
        <section id="debug-advanced-settings" className="debug-advanced-settings" aria-label="Configuration avancée du diagnostic">
          <div className="workspace-heading"><div><p className="eyebrow">OUTILS AVANCÉS</p><h3>Configuration du diagnostic multi-modèles</h3><p>Ces réglages techniques servent aux essais de diagnostic et restent séparés de l’évaluation indépendante.</p></div></div>
          <article className="panel ollama-panel">
          <div className="panel-heading"><span className="number">03</span><div><h3>Modèles du diagnostic</h3><p>Configurez votre serveur et vérifiez les modèles installés.</p></div></div>
        <div className="diagnostic-ai-profile-controls" aria-label="Profils de configuration IA">
          <label className="field-label" htmlFor="debug-ai-model-profile">Configuration enregistrée</label>
          <div className="ai-profile-row">
            <DesignSystemSelect id="debug-ai-model-profile" value={selectedAiModelProfileId} onChange={(event) => { const profile = aiModelProfiles.find((item) => item.id === event.target.value); if (profile) { setAiModelProfileName(profile.name); applyAiModelProfile(profile); } else setSelectedAiModelProfileId(''); }}>
              <option value="">Configuration actuelle</option>
              {aiModelProfiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.name} · {profile.mode === 'arbitrate' ? 'avec arbitre' : profile.mode === 'compare' ? 'comparaison' : 'un modèle'} · {profile.configuration.correctionMethod === 'visual-decision' ? 'vision + décisionnel direct' : profile.configuration.correctionMethod === 'decision' ? 'décisionnelle' : 'classique'}</option>)}
            </DesignSystemSelect>
            <input aria-label="Nom du profil IA" value={aiModelProfileName} onChange={(event) => setAiModelProfileName(event.target.value)} placeholder="Nom du profil" />
          </div>
          <div className="ai-profile-actions"><Button variant="secondary" onClick={saveAiModelProfile}>Enregistrer cette configuration</Button><Button variant="secondary" disabled={!selectedAiModelProfileId || busy || pilotBusy} onClick={() => setPendingAiProfileRemoval(aiModelProfiles.find((profile) => profile.id === selectedAiModelProfileId) ?? null)}>Supprimer cette configuration</Button><Button variant="secondary" disabled={busy || pilotBusy || aiModelProfiles.length === 0} onClick={() => setManagingAiProfiles(true)}>Gérer les configurations ({aiModelProfiles.length})</Button></div>
          {aiModelProfileMessage && <StatusNotice tone={aiModelProfileTone}>{aiModelProfileMessage}</StatusNotice>}
        </div>
          <label className="field-label" htmlFor="ollama-endpoint">Adresse du serveur</label>
          <input id="ollama-endpoint" value={endpoint} disabled={connectingAi} onChange={(event) => updateAiEndpoint(event.target.value)} placeholder="http://localhost:1234" />
          <label className="field-label" htmlFor="ollama-vision-model">Modèle de lecture (vision)</label>
          {availableModels.length > 0 ? <DesignSystemSelect id="ollama-vision-model" value={visionModel} onChange={(event) => { setVisionModel(event.target.value); setTranscription(null); }}>{availableModels.map((item) => <option key={item} value={item}>{item}</option>)}</DesignSystemSelect> : <input id="ollama-vision-model" value={visionModel} onChange={(event) => setVisionModel(event.target.value)} placeholder="ex. gemma3:4b, qwen2.5vl" />}
          <p className="hint">Ce modèle lit les images et transcrit la copie sans la corriger. Vous pouvez réutiliser la transcription pour relancer l’analyse sans relire la copie.</p>
          <label className="field-label" htmlFor="ollama-analysis-model">Modèle d’analyse et de notation</label>
          {availableModels.length > 0 ? <DesignSystemSelect id="ollama-analysis-model" value={analysisModel} onChange={(event) => setAnalysisModel(event.target.value)}>{availableModels.map((item) => <option key={item} value={item}>{item}</option>)}</DesignSystemSelect> : <input id="ollama-analysis-model" value={analysisModel} onChange={(event) => setAnalysisModel(event.target.value)} placeholder="ex. qwen3.5:4b, phi4-mini" />
          }
          <div className="diagnostic-experiment">
            <p className="eyebrow">EXPÉRIMENTAL · DIAGNOSTIC UNIQUEMENT</p>
            <label className="field-label" htmlFor="diagnostic-strategy">Stratégie de comparaison</label>
            <DesignSystemSelect id="diagnostic-strategy" value={diagnosticStrategy} onChange={(event) => setDiagnosticStrategy(event.target.value as DiagnosticStrategy)}>
              <option value="single">Un modèle — référence</option>
              <option value="compare">Deux modèles — comparer les avis</option>
              <option value="arbitrate">Deux modèles + un arbitre</option>
            </DesignSystemSelect>
            <p className="hint">L’option « Analyser critère par critère » s’applique à la stratégie « Un modèle ». Les stratégies multi-modèles conservent un appel par modèle sur le barème complet.</p>
            {diagnosticStrategy !== 'single' && <>
              <label className="field-label" htmlFor="diagnostic-second-model">Second modèle d’analyse</label>
              {availableModels.length > 0 ? <DesignSystemSelect id="diagnostic-second-model" value={secondAnalysisModel} onChange={(event) => setSecondAnalysisModel(event.target.value)}>{availableModels.map((item) => <option key={item} value={item}>{item}</option>)}</DesignSystemSelect> : <input id="diagnostic-second-model" value={secondAnalysisModel} onChange={(event) => setSecondAnalysisModel(event.target.value)} placeholder="Nom du second modèle" />}
              <p className="hint">Les deux modèles évaluent indépendamment la même transcription et le même barème. Ils sont exécutés successivement pour limiter la pression mémoire.</p>
            </>}
            {diagnosticStrategy === 'arbitrate' && <>
              <label className="field-label" htmlFor="diagnostic-arbitrator-model">Modèle arbitre</label>
              {availableModels.length > 0 ? <DesignSystemSelect id="diagnostic-arbitrator-model" value={arbitratorModel} onChange={(event) => setArbitratorModel(event.target.value)}>{availableModels.map((item) => <option key={item} value={item}>{item}</option>)}</DesignSystemSelect> : <input id="diagnostic-arbitrator-model" value={arbitratorModel} onChange={(event) => setArbitratorModel(event.target.value)} placeholder="Modèle qui réexamine les deux avis" />}
              <p className="hint">L’arbitre réexamine les preuves et le barème ; il ne fait ni moyenne ni vote. Son avis reste une proposition à vérifier par l’enseignant.</p>
            </>}
            <p className="hint">Ces options ne sont appliquées qu’en mode Diagnostic IA. Le mode Correction reste sur un seul modèle.</p>
          </div>
          <label className="analysis-thinking-option" htmlFor="debug-criterion-by-criterion"><input id="debug-criterion-by-criterion" type="checkbox" checked={criterionByCriterion} disabled={correctionMethod !== 'generative'} onChange={(event) => setCriterionByCriterion(event.target.checked)} /><span><strong>Analyser critère par critère</strong><small>Un appel séquentiel par critère. Désactivez pour envoyer tout le barème en une seule requête.</small></span></label>
          <label className="analysis-thinking-option" htmlFor="ollama-analysis-thinking">
            <input id="ollama-analysis-thinking" type="checkbox" checked={analysisThinking} onChange={(event) => setAnalysisThinking(event.target.checked)} />
            <span><strong>Activer le mode thinking pour l’analyse</strong><small>Désactivé par défaut. Peut améliorer le raisonnement, mais allonger fortement le temps de correction et ne fonctionne pas avec tous les modèles.</small></span>
          </label>
          <button type="button" className="secondary-button full-button" disabled={busy} onClick={() => void testAiConnection()}>{connectingAi ? 'Connexion en cours…' : 'Tester la connexion et lister les modèles'}</button>{connectingAi && <button type="button" className="secondary-button" onClick={stopAiConnection}>Annuler le test de connexion</button>}
          {connectionMessage && <StatusNotice tone={connectionTone}>{connectionMessage}</StatusNotice>}
          <p className="hint">Le modèle de lecture doit accepter les images ; le modèle d’analyse peut être textuel. Si le navigateur bloque la connexion, configurez les origines CORS du serveur pour votre adresse locale.</p></article>
          <div className="debug-run-actions"><button type="button" className="primary-button" disabled={busy || !images.length || !gradingModelsReady || !validation.valid || !subjectReady || Boolean(diagramIssue)} onClick={() => { if (isScientificDiagramAssignment) void queueCurrentCopy(); else void gradeCopies(); }}>{busy ? 'Diagnostic local en cours…' : 'Lancer le diagnostic avancé'}</button>{busy && <button type="button" className="secondary-button" onClick={cancelModelEvaluation}>Annuler après l’appel en cours</button>}</div>
        </section>
        <section className="transcription-review"><h3>Transcription actuellement chargée</h3>{transcription ? <pre>{transcription}</pre> : <p className="hint">Aucune transcription disponible.</p>}</section>
        <section className="transcription-review"><h3>Dernière réponse reçue en streaming</h3>{streamedOutput ? <pre>{streamedOutput}</pre> : <p className="hint">Aucune réponse en streaming disponible.</p>}</section>
        <section className="transcription-review"><h3>Sorties brutes des modèles ({diagnosticRuns.length})</h3>{diagnosticRuns.length ? diagnosticRuns.map((run, index) => <details key={run.kind + run.model + index} className="rubric-import-raw-response"><summary>{run.model} · {run.kind} · {formatElapsed(Math.round(run.elapsedMs / 1000))}</summary><pre>{run.raw}</pre></details>) : <p className="hint">Aucune trace technique enregistrée. Lancez une expérience dans « Évaluation des modèles » puis revenez ici pour examiner les réponses brutes.</p>}</section>
        <section className="transcription-review debug-evaluation-traces"><h3>Traces des évaluations indépendantes ({modelEvaluationResults.length})</h3>{modelEvaluationResults.length ? modelEvaluationResults.map((result) => <details key={result.profileId} className="rubric-import-raw-response"><summary>{result.profileName} · {result.status} · {formatElapsed(Math.round(result.elapsedMs / 1000))}</summary><p>Lecture : {result.readingMs ? formatElapsed(Math.round(result.readingMs / 1000)) : '—'} · Analyse : {result.analysisMs ? formatElapsed(Math.round(result.analysisMs / 1000)) : '—'} · Tokens : {result.tokens === null ? 'non mesurés' : formatTokenCount(result.tokens)}</p>{result.error && <div className="evaluation-error-panel"><p className="validation" role="alert">{result.error}</p><details className="evaluation-error-details"><summary>Voir les détails de l’erreur</summary><div><p><strong>Configuration :</strong> {result.profileName}</p><p><strong>Étape :</strong> {evaluationStageMode === 'vision' ? 'Vision' : evaluationStageMode === 'analysis' ? 'Analyse' : 'Parcours complet'}</p>{result.diagnosticRuns?.length ? <><h5>Appels terminés avant l’échec</h5><ol>{result.diagnosticRuns.map((run, index) => <li key={index}><strong>{run.model}</strong> · {run.stage === 'reading' ? 'Vision' : run.stage === 'arbitration' ? 'Arbitrage' : 'Analyse'} · {formatElapsed(Math.round(run.elapsedMs / 1000))}{run.doneReason ? ' · fin : ' + run.doneReason : ''}{run.generatedTokens !== undefined ? ' · ' + run.generatedTokens + ' tokens générés' : ''}{run.generationTokenLimit !== undefined ? ' · limite demandée : ' + run.generationTokenLimit : ''}{run.raw && <pre>{run.raw}</pre>}</li>)}</ol></> : <p>Aucun appel n’a pu être enregistré comme terminé avant l’échec.</p>}{result.raw ? <><h5>Dernière réponse brute conservée</h5><pre>{result.raw}</pre></> : <p>Aucune réponse brute complète n’a été conservée pour cet échec.</p>}</div></details></div>}{result.transcription && <><h4>Transcription</h4><pre>{result.transcription}</pre></>}{result.raw && <><h4>Réponse brute</h4><pre>{result.raw}</pre></>}</details>) : <p className="hint">Les réponses brutes des expériences indépendantes apparaîtront ici après un lancement dans Évaluation des modèles.</p>}</section>
            {(interfaceMode as string) === 'debug' && transcription && diagnosticRuns.filter((run) => run.kind === 'model').length === 2 && <button type="button" className="secondary-button full-button" disabled={busy || !arbitratorModel.trim()} onClick={() => void gradeCopies('arbitrate-only')}>Relancer uniquement l’arbitrage avec les deux avis enregistrés</button>}

      {(interfaceMode as string) === 'debug' && <section className="panel diagnostic-results" aria-labelledby="diagnostic-results-title">
        <div className="panel-heading"><span className="number">IA</span><div><h3 id="diagnostic-results-title">Résultats de l’expérience multi-modèles</h3><p>Notes et temps mesurés sur cette copie. Consultez les sorties ci-dessous.</p></div></div>
        {diagnosticRuns.length === 0 ? <div className="diagnostic-empty-state">
          <span className="diagnostic-empty-icon" aria-hidden="true">↗</span>
          <div><h4>Aucun résultat pour le moment</h4><p>Préparez le barème et importez une copie, puis lancez une analyse. Les résultats des modèles apparaîtront ici pour cette même copie et cette même consigne.</p><p className="diagnostic-reference-optional-note">Pas encore de correction de référence validée ? Aucun problème : comparez les modèles dès maintenant et ajoutez une référence plus tard si vous le souhaitez.</p></div>
          <button type="button" className="secondary-button" onClick={() => document.getElementById('debug-advanced-settings')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>Préparer une expérience</button>
        </div> : <>
        {(() => {
          const independent = diagnosticRuns.filter((run) => run.kind === 'model');
          if (independent.length !== 2) return null;
          const first = safeDiagnosticProposal(independent[0].raw, rubric);
          const second = safeDiagnosticProposal(independent[1].raw, rubric);
          if (!first || !second) return <p className="hint">Impossible de comparer les notes automatiquement : au moins une sortie intermédiaire ne respecte pas le format de correction attendu. Consultez les sorties brutes ci-dessous.</p>;
          const comparison = compareDiagnosticProposals(first, second, rubric);
          return <div className="diagnostic-comparison-summary">
            <div className="diagnostic-total"><span>{independent[0].model}</span><strong>{comparison.firstTotal} / {validation.maximumPoints}</strong></div>
            <div className="diagnostic-total"><span>{independent[1].model}</span><strong>{comparison.secondTotal} / {validation.maximumPoints}</strong></div>
            <p className="hint">Écart total : {comparison.totalDifference > 0 ? '+' : ''}{comparison.totalDifference} point(s) pour le second modèle. {comparison.disagreements.length} critère(s) avec des notes différentes.</p>
            {comparison.disagreements.length > 0 && <ul className="diagnostic-disagreements">{comparison.disagreements.map((item) => <li key={item.criterionId}><span>{item.title}</span><strong>{item.firstPoints} → {item.secondPoints} / {item.maxPoints}</strong></li>)}</ul>}
          </div>;
        })()}
        {(() => {
          const savedReference = timingHistory.find((record) => record.id === currentTimingRecordId)?.referenceScores;
          const reference = savedReference && validateDiagnosticReference(savedReference, rubric).valid ? savedReference : null;
          const modelRuns = diagnosticRuns.filter((run) => run.kind === 'model' || run.kind === 'arbitrator');
          const comparisons = reference ? modelRuns.map((run) => {
            const parsed = safeDiagnosticProposal(run.raw, rubric);
            if (!parsed) return { run, comparison: null };
            return { run, comparison: compareWithDiagnosticReference(buildDiagnosticScore(parsed, rubric).criterionScores, reference, rubric) };
          }) : [];
          return <section className="diagnostic-reference" aria-labelledby="diagnostic-reference-title">
            <div className="diagnostic-reference-heading">
              <div><h4 id="diagnostic-reference-title">Correction de référence <span>(facultative)</span></h4><p>Tu peux lancer les essais tout de suite. Quand tu disposes d’une correction validée par le professeur, saisis les points attribués à chaque critère pour mesurer l’écart réel. Cette référence reste sur cet appareil.</p></div>
            </div>
            <div className="diagnostic-reference-fields">{rubric.criteria.map((criterion) => <label className="diagnostic-reference-field" key={criterion.id}>
              <span>{criterion.title}<small>Sur {criterion.maxPoints} point(s)</small></span>
              <input type="number" min="0" max={criterion.maxPoints} step="0.25" inputMode="decimal" aria-label={`Note de référence — ${criterion.title}`} value={referenceScoreInputs[criterion.id] ?? savedReference?.find((score) => score.criterionId === criterion.id)?.points.toString() ?? ''} onChange={(event) => setReferenceScoreInputs((current) => ({ ...current, [criterion.id]: event.target.value }))} />
            </label>)}</div>
            <div className="diagnostic-reference-actions"><button type="button" className="secondary-button" disabled={!currentTimingRecordId || !rubric.criteria.length} onClick={saveDiagnosticReference}>Enregistrer la référence</button>{savedReference && <button type="button" className="text-button" onClick={clearDiagnosticReference}>Retirer cette référence</button>}</div>
            <p className={referenceMessage.startsWith('Correction de référence enregistrée') ? 'diagnostic-reference-message success' : 'diagnostic-reference-message'} role="status">{referenceMessage || 'Aucune référence n’est nécessaire pour lancer ou comparer des essais.'}</p>
            {reference && <div className="diagnostic-reference-comparisons"><h5>Écart par rapport à la référence validée</h5><p className="hint">L’erreur absolue moyenne est calculée en points par critère ; plus elle est faible, plus les notes sont proches. Elle ne remplace pas la vérification pédagogique.</p>
              {comparisons.map(({ run, comparison }) => <div className="diagnostic-reference-comparison" key={run.kind + run.model}>
                <strong>{run.kind === 'arbitrator' ? 'Arbitre' : 'Modèle'} · {run.model}</strong>
                {comparison ? <span>Erreur moyenne : <b>{comparison.meanAbsoluteError} pt</b> · Correspondances exactes : <b>{comparison.exactMatches}/{comparison.comparedCriteria}</b> · Écart de note totale : <b>{comparison.absoluteTotalError} pt</b></span> : <span>Non comparable : sortie structurée indisponible.</span>}
              </div>)}
            </div>}
          </section>;
        })()}
        <div className="diagnostic-run-list">{diagnosticRuns.map((run, index) => {
          const parsed = run.kind === 'vision' || run.doneReason === 'length' ? null : safeDiagnosticProposal(run.raw, rubric);
          const total = parsed?.criteria.reduce((sum, item) => sum + item.points, 0);
          return <details className="diagnostic-run" key={run.kind + run.model + index}>
            <summary><span><strong>{run.kind === 'vision' ? 'Lecture / transcription' : run.kind === 'arbitrator' ? 'Arbitre' : 'Avis indépendant'} · {run.model}</strong><small>{run.kind === 'vision' ? 'Lecture locale de la page' : run.kind === 'arbitrator' ? 'Synthèse finale' : 'Correction indépendante'}{total === undefined ? '' : ' · Note : ' + total + ' / ' + validation.maximumPoints}</small></span><strong>{formatModelTime(run.providerDurationMs)}</strong></summary>
            {run.kind === 'vision' ? <div className="diagnostic-run-metrics diagnostic-usage-run-metrics" aria-label={`Consommation de ${run.model}`}>
              <div><span>Tokens d’entrée</span><strong>{formatTokenCount(run.promptTokens)}</strong></div>
              <div><span>Tokens générés</span><strong>{formatTokenCount(run.generatedTokens)}</strong></div>
              <div><span>Total de tokens</span><strong>{formatTokenCount(run.totalTokens)}</strong></div>
              <div><span>Vitesse de génération</span><strong>{run.tokensPerSecond === undefined ? '—' : run.tokensPerSecond.toFixed(2).replace('.', ',') + ' tokens/s'}</strong></div>
              <div><span>Chargement du modèle</span><strong>{run.loadMs === undefined ? '—' : formatElapsed(Math.round(run.loadMs / 1000))}</strong></div>
              <div><span>Prétraitement du prompt</span><strong>{run.promptEvaluationMs === undefined ? '—' : formatElapsed(Math.round(run.promptEvaluationMs / 1000))}</strong></div>
            </div> : <div className="diagnostic-run-metrics" aria-label={`Indicateurs de qualité pour ${run.model}`}>
              <div><span>Format exploitable</span><strong className={parsed ? 'metric-good' : 'metric-warning'}>{parsed ? 'Oui' : 'Non'}</strong></div>
              <div><span>Critères évalués</span><strong>{parsed ? parsed.criteria.length : 0} / {rubric.criteria.length}</strong></div>
              <div><span>Confiance moyenne déclarée</span><strong>{parsed && parsed.criteria.length ? Math.round(parsed.criteria.reduce((sum, item) => sum + (item.confidence === 'high' ? 3 : item.confidence === 'medium' ? 2 : 1), 0) / parsed.criteria.length * 100 / 3) : '—'}{parsed && parsed.criteria.length ? ' %' : ''}</strong></div>
              <div><span>Questions au professeur</span><strong>{parsed?.questionsForTeacher.length ?? '—'}</strong></div>
              <div><span>Tokens d’entrée</span><strong>{formatTokenCount(run.promptTokens)}</strong></div>
              <div><span>Tokens générés</span><strong>{formatTokenCount(run.generatedTokens)}</strong></div>
              <div><span>Total de tokens</span><strong>{formatTokenCount(run.totalTokens)}</strong></div>
              <div><span>Vitesse de génération</span><strong>{run.tokensPerSecond === undefined ? '—' : run.tokensPerSecond.toFixed(2).replace('.', ',') + ' tokens/s'}</strong></div>
              <div><span>Chargement du modèle</span><strong>{run.loadMs === undefined ? '—' : formatElapsed(Math.round(run.loadMs / 1000))}</strong></div>
            </div>}
            <div className="diagnostic-run-metrics diagnostic-termination-metrics" aria-label={`Terminaison du serveur pour ${run.model}`}>
              <div><span>Fin de génération</span><strong className={run.doneReason === 'length' ? 'metric-warning' : ''}>{run.doneReason === 'length' ? 'Limite atteinte (length)' : run.doneReason ?? 'Non fournie par le serveur'}</strong></div>
              <div><span>Contexte demandé</span><strong>{run.contextTokens === undefined ? '—' : formatTokenCount(run.contextTokens) + ' tokens'}</strong></div>
              <div><span>Limite de génération</span><strong>{run.generationTokenLimit === undefined ? '—' : formatTokenCount(run.generationTokenLimit) + ' tokens'}</strong></div>
              <div><span>Raisonnement séparé</span><strong>{run.thinkingPresent === undefined ? 'Non mesuré' : run.thinkingPresent ? 'Présent' : 'Absent'}</strong></div>
            </div>
            {run.doneReason === 'length' && <p className="diagnostic-raw-warning">Le serveur a interrompu cette génération à la limite de tokens. La sortie partielle est conservée pour le diagnostic, mais ne constitue pas une correction exploitable.</p>}
            {run.kind === 'vision' ? <p className="hint">La transcription est conservée dans le panneau « Vérifier le texte lu par l’IA » ; cette entrée affiche uniquement les métriques de la requête de lecture.</p> : parsed ? <><p className="diagnostic-run-summary">{parsed.summary}</p><ul className="diagnostic-disagreements">{parsed.criteria.map((item) => {
              const criterion = rubric.criteria.find((entry) => entry.id === item.criterionId);
              return <li key={item.criterionId}><span><strong>{criterion?.title ?? item.criterionId}</strong><small>{item.rationale}</small><small>Preuve : {item.evidence || 'Aucune preuve textuelle fournie'}</small><small className={item.confidence === 'low' ? 'diagnostic-confidence low' : 'diagnostic-confidence'}>{item.confidence === null ? 'Confiance indisponible' : 'Confiance déclarée : ' + (item.confidence === 'high' ? 'élevée' : item.confidence === 'medium' ? 'moyenne' : 'faible')}</small></span><strong>{item.points} / {criterion?.maxPoints ?? 0}</strong></li>;
            })}</ul>
            {parsed.questionsForTeacher.length > 0 && <div className="diagnostic-questions"><strong>Points nécessitant un arbitrage humain</strong><ul>{parsed.questionsForTeacher.map((question, questionIndex) => <li key={questionIndex}>{question}</li>)}</ul></div>}</> : <><p className="diagnostic-raw-warning">La sortie n’a pas pu être interprétée comme une correction structurée. Elle ne doit pas être considérée comme une note exploitable.</p><pre>{run.raw}</pre></>}
          </details>;
        })}</div>
        </>}
      </section>}

        <details className="debug-performance-history"><summary>Historique et comparaison des performances</summary>
      {timingHistory.length > 0 && <section className="timing-history" aria-labelledby="timing-history-title">
        <div className="timing-history-heading diagnostic-dashboard-header">
          <div><p className="eyebrow">LABORATOIRE IA</p><h2 id="timing-history-title">Tableau de bord des expériences</h2><p>Comparez les compromis entre qualité, consommation et vitesse sur les mêmes devoirs et barèmes.</p></div>
          <div className="diagnostic-dashboard-header-actions"><button type="button" className="text-button" onClick={() => { setTimingHistory([]); setSelectedComparisonIds([]); try { window.localStorage.removeItem(timingHistoryKey); } catch { /* History is already cleared in the current view. */ } }}>Effacer l’historique</button></div>
        </div>
        {(() => {
          const allRuns = timingHistory.flatMap((item) => item.diagnosticRuns ?? []);
          const measuredRuns = allRuns.filter((run) => run.promptTokens !== undefined || run.generatedTokens !== undefined);
          const models = [...new Set([...timingHistory.flatMap((item) => [item.visionModel, item.analysisModel]), ...allRuns.map((run) => run.model)].filter(Boolean))];
          const promptTokens = measuredRuns.reduce((sum, run) => sum + (run.promptTokens ?? 0), 0);
          const generatedTokens = measuredRuns.reduce((sum, run) => sum + (run.generatedTokens ?? 0), 0);
          const generationMs = measuredRuns.reduce((sum, run) => sum + (run.generationMs ?? 0), 0);
          return <div className="diagnostic-usage-overview" aria-label="Synthèse de consommation des modèles">
            <div><span>Modèles observés</span><strong>{models.length}</strong></div>
            <div><span>Temps cumulé du serveur</span><strong>{formatModelTime(sumReportedProviderDurationForRuns(allRuns))}</strong><small>Temps écoulé conservé pour le diagnostic</small></div>
            <div><span>Tokens mesurés (entrée + sortie)</span><strong>{formatTokenCount(promptTokens + generatedTokens)}</strong><small>{measuredRuns.length}/{allRuns.length} appels mesurés</small></div>
            <div><span>Vitesse de génération pondérée</span><strong>{generationMs > 0 ? (generatedTokens / (generationMs / 1000)).toFixed(2).replace('.', ',') + ' tokens/s' : '—'}</strong></div>
          </div>;
        })()}
        {(() => {
          const selectedComparisons = timingHistory.filter((item) => selectedComparisonIds.includes(item.id)).slice(0, 2);
          if (selectedComparisons.length < 2) return <section className="diagnostic-comparison-panel" aria-labelledby="diagnostic-comparison-title">
            <div className="diagnostic-comparison-heading"><div><p className="eyebrow">COMPARAISON VISUELLE</p><h3 id="diagnostic-comparison-title">Comparer deux essais</h3><p>Sélectionnez deux lignes de l’historique pour comparer les performances et les consommations côte à côte.</p></div><span className="diagnostic-comparison-count">{selectedComparisons.length}/2 sélectionné(s)</span></div>
            <p className="diagnostic-comparison-empty">{selectedComparisons.length === 0 ? 'Cochez deux essais dans le tableau ci-dessous pour afficher les graphiques.' : 'Encore un essai à sélectionner pour afficher les graphiques.'}</p>
          </section>;
          const usageFor = (record: TimingRecord) => {
            const runs = record.diagnosticRuns ?? [];
            const measuredRuns = runs.filter((run) => run.promptTokens !== undefined || run.generatedTokens !== undefined);
            return {
              prompt: measuredRuns.length ? measuredRuns.reduce((sum, run) => sum + (run.promptTokens ?? 0), 0) : null,
              generated: measuredRuns.length ? measuredRuns.reduce((sum, run) => sum + (run.generatedTokens ?? 0), 0) : null,
              groups: groupDiagnosticUsage(runs),
            };
          };
          const usage = selectedComparisons.map((record) => usageFor(record));
          const metrics = [
            { key: 'duration', label: 'Temps total du serveur', unit: 's', values: selectedComparisons.map((record) => { const ms = sumReportedProviderDurationForRuns(record.diagnosticRuns ?? []); return ms === null ? null : ms / 1000; }), display: (value: number | null) => value === null ? 'Non mesuré' : formatElapsed(Math.round(value)) },
            { key: 'prompt', label: 'Tokens d’entrée', unit: 'tokens', values: usage.map((item) => item.prompt), display: (value: number | null) => value === null ? '—' : formatTokenCount(value) },
            { key: 'generated', label: 'Tokens générés', unit: 'tokens', values: usage.map((item) => item.generated), display: (value: number | null) => value === null ? '—' : formatTokenCount(value) },
            { key: 'score', label: 'Note proposée', unit: 'points', values: selectedComparisons.map((record) => record.modelScore), display: (value: number | null) => value === null ? 'Non disponible' : String(value) },
          ];
          const allGroups = usage.flatMap((item, index) => item.groups.map((group) => ({ ...group, runIndex: index })));
          const rubricFor = (record: TimingRecord) => record.rubricSnapshot ?? rubric;
          const rubricSignature = (record: TimingRecord) => JSON.stringify(rubricFor(record).criteria.map((criterion) => ({ id: criterion.id, title: criterion.title, description: criterion.description, maxPoints: criterion.maxPoints })));
          const referenceSource = selectedComparisons.find((record) => {
            const reference = record.referenceScores;
            return Boolean(reference && validateDiagnosticReference(reference, rubricFor(record)).valid);
          });
          const sharedReference = referenceSource?.referenceScores;
          const modelScores = selectedComparisons.flatMap((record, runIndex) => {
            const recordRubric = rubricFor(record);
            const compatibleSharedReference = Boolean(record.assignmentId && sharedReference && selectedComparisons.every((candidate) => candidate.assignmentId === record.assignmentId && rubricSignature(candidate) === rubricSignature(record)));
            const reference = compatibleSharedReference ? sharedReference : record.referenceScores;
            const validReference = reference && validateDiagnosticReference(reference, recordRubric).valid ? reference : null;
            return (record.diagnosticRuns ?? [])
              .filter((run) => run.kind === 'model' || run.kind === 'arbitrator')
              .map((run) => {
                const parsed = safeDiagnosticProposal(run.raw, recordRubric);
                const score = parsed ? buildDiagnosticScore(parsed, recordRubric) : null;
                const referenceComparison = score && validReference ? compareWithDiagnosticReference(score.criterionScores, validReference, recordRubric) : null;
                const maxPoints = recordRubric.criteria.reduce((sum, criterion) => sum + criterion.maxPoints, 0);
                const usageGroup = groupDiagnosticUsage([run])[0];
                const tokens = run.promptTokens !== undefined || run.generatedTokens !== undefined ? (run.promptTokens ?? 0) + (run.generatedTokens ?? 0) : null;
                const qualityPercent = referenceComparison && maxPoints > 0
                  ? Math.max(0, 100 - referenceComparison.absoluteTotalError / maxPoints * 100)
                  : score?.modelScore !== null && score?.modelScore !== undefined && maxPoints > 0 ? score.modelScore / maxPoints * 100 : null;
                const criterionErrors = score && validReference && referenceComparison ? recordRubric.criteria.flatMap((criterion) => {
                  const modelCriterion = score.criterionScores.find((item) => item.criterionId === criterion.id);
                  const referenceCriterion = validReference.find((item) => item.criterionId === criterion.id);
                  return modelCriterion && referenceCriterion ? [{ id: criterion.id, title: criterion.title, maxPoints: criterion.maxPoints, modelPoints: modelCriterion.points, referencePoints: referenceCriterion.points, error: Math.abs(modelCriterion.points - referenceCriterion.points) }] : [];
                }) : [];
                return { record, run, runIndex, score: score?.modelScore ?? null, maxPoints, elapsedSeconds: run.providerDurationMs === undefined ? null : run.providerDurationMs / 1000, tokens, usageGroup, referenceComparison, qualityPercent, criterionErrors, hasReference: Boolean(validReference), assignmentTitle: record.assignmentTitle ?? 'Devoir historique' };
              });
          });
          const maxGroupElapsed = Math.max(1, ...allGroups.map((group) => group.providerDurationMs ?? 0));
          const maxGroupTokens = Math.max(1, ...allGroups.map((group) => group.promptTokens + group.generatedTokens));
          const plotMaxSeconds = Math.max(1, ...modelScores.map((item) => item.elapsedSeconds ?? 0));
          const plotMaxTokens = Math.max(1, ...modelScores.map((item) => item.tokens ?? 0));
          const hasReferenceQuality = modelScores.length > 0 && modelScores.every((item) => item.referenceComparison !== null);
          const qualityMetricLabel = hasReferenceQuality ? 'Proximité de la référence' : 'Note proposée (% du barème)';
          const scatterPoints = modelScores.map((item, index) => ({
            ...item,
            qualityPercent: hasReferenceQuality ? item.qualityPercent : item.score !== null && item.maxPoints > 0 ? item.score / item.maxPoints * 100 : null,
            x: 76 + (item.elapsedSeconds ?? 0) / plotMaxSeconds * 590,
            radius: 6 + Math.sqrt((item.tokens ?? 0) / plotMaxTokens) * 8,
            key: item.record.id + item.run.model + index,
          })).filter((item) => item.qualityPercent !== null && item.elapsedSeconds !== null).map((item) => ({
            ...item,
            y: 224 - (item.qualityPercent ?? 0) / 100 * 170,
          }));
          return <section className="diagnostic-comparison-panel" aria-labelledby="diagnostic-comparison-title">
            <div className="diagnostic-comparison-heading"><div><p className="eyebrow">COMPARAISON VISUELLE</p><h3 id="diagnostic-comparison-title">Comparaison de deux essais</h3><p>Les barres partagent la même échelle au sein de chaque graphique. Les valeurs indisponibles restent distinctes de zéro.</p></div><button type="button" className="text-button" onClick={() => setSelectedComparisonIds([])}>Réinitialiser la sélection</button></div>
            {selectedComparisons[0].assignmentId !== selectedComparisons[1].assignmentId || rubricSignature(selectedComparisons[0]) !== rubricSignature(selectedComparisons[1]) ? <p className="diagnostic-comparison-warning" role="note">Ces essais ne partagent pas le même devoir et le même barème. Les temps et tokens restent comparables ; les notes et écarts pédagogiques doivent être interprétés avec prudence.</p> : null}
            <div className="diagnostic-comparison-legend">{selectedComparisons.map((record, index) => <div key={record.id}><span className={index === 0 ? 'comparison-swatch comparison-swatch-a' : 'comparison-swatch comparison-swatch-b'}></span><span><strong>Essai {index === 0 ? 'A' : 'B'}</strong><small>{record.visionModel} / {record.analysisModel} · {new Date(record.completedAt).toLocaleString()}</small></span></div>)}</div>
            <div className="diagnostic-comparison-charts">{metrics.map((metric) => {
              const values = metric.values.map((value) => typeof value === 'number' && Number.isFinite(value) ? value : null);
              const max = Math.max(1, ...values.map((value) => value ?? 0));
              return <article className="diagnostic-comparison-chart" key={metric.key}>
                <h4>{metric.label}</h4>
                {values.map((value, index) => <div className="diagnostic-comparison-bar-row" key={selectedComparisons[index].id}>
                  <div className="diagnostic-comparison-bar-label"><span>Essai {index === 0 ? 'A' : 'B'}</span><strong>{metric.display(value)}</strong></div>
                  <div className="diagnostic-comparison-track" role="img" aria-label={`Essai ${index === 0 ? 'A' : 'B'} : ${metric.display(value)}`}><span className={index === 0 ? 'comparison-bar-a' : 'comparison-bar-b'} style={{ width: value === null ? '0%' : `${Math.max(value > 0 ? 2 : 0, value / max * 100)}%` }} /></div>
                </div>)}
              </article>;
            })}</div>
            <div className="diagnostic-comparison-stage">
              <div><h4>Temps et tokens par modèle / étape</h4><p>Chaque barre de temps utilise la même échelle entre les deux essais. Les appels sans métriques du serveur restent signalés.</p></div>
              {allGroups.length === 0 ? <p className="diagnostic-comparison-empty">Aucun détail par modèle enregistré dans ces essais.</p> : <div className="diagnostic-comparison-models">{allGroups.map((group, index) => <article key={selectedComparisons[group.runIndex].id + group.stage + group.model + index}>
                <div className="diagnostic-comparison-model-heading"><span className={group.runIndex === 0 ? 'comparison-swatch comparison-swatch-a' : 'comparison-swatch comparison-swatch-b'}></span><strong>Essai {group.runIndex === 0 ? 'A' : 'B'} · {group.model}</strong><small>{diagnosticStageLabel(group.stage)} · {group.calls} appel(s)</small></div>
                <div className="diagnostic-comparison-bar-label"><span>Temps cumulé</span><strong>{formatModelTime(group.providerDurationMs)}</strong></div>
                <div className="diagnostic-comparison-track" role="img" aria-label={`Temps ${group.model} ${diagnosticStageLabel(group.stage)} : ${formatModelTime(group.providerDurationMs)}`}><span className={group.runIndex === 0 ? 'comparison-bar-a' : 'comparison-bar-b'} style={{ width: `${(group.providerDurationMs ?? 0) / maxGroupElapsed * 100}%` }} /></div>
                <div className="diagnostic-comparison-bar-label"><span>Tokens entrée + sortie</span><strong>{group.measuredCalls ? formatTokenCount(group.promptTokens + group.generatedTokens) : 'Non mesurés'}</strong></div>
                <div className="diagnostic-comparison-track" role="img" aria-label={`Tokens ${group.model} ${diagnosticStageLabel(group.stage)} : ${group.measuredCalls ? formatTokenCount(group.promptTokens + group.generatedTokens) : 'non mesurés'}`}><span className={group.runIndex === 0 ? 'comparison-bar-a' : 'comparison-bar-b'} style={{ width: group.measuredCalls ? `${(group.promptTokens + group.generatedTokens) / maxGroupTokens * 100}%` : '0%' }} /></div>
              </article>)}</div>}
            </div>
            <div className="diagnostic-dashboard-kpis" aria-label="Indicateurs qualité, coût et vitesse">
              <article className="diagnostic-kpi quality"><span className="diagnostic-kpi-icon" aria-hidden="true">◎</span><div><span>Qualité mesurée</span><strong>{hasReferenceQuality ? 'Référence active' : 'À confirmer'}</strong><small>{hasReferenceQuality ? 'Écart aux notes du professeur' : 'La note proposée n’est pas une mesure de justesse'}</small></div></article>
              <article className="diagnostic-kpi cost"><span className="diagnostic-kpi-icon" aria-hidden="true">◈</span><div><span>Consommation comparée</span><strong>{modelScores.filter((item) => item.tokens !== null).length} modèle(s) mesuré(s)</strong><small>Tokens d’entrée + de sortie réellement remontés par le serveur</small></div></article>
              <article className="diagnostic-kpi speed"><span className="diagnostic-kpi-icon" aria-hidden="true">◷</span><div><span>Temps de calcul</span><strong>{modelScores.length && modelScores.every((item) => item.elapsedSeconds !== null) ? formatElapsed(Math.round(modelScores.reduce((sum, item) => sum + (item.elapsedSeconds ?? 0), 0))) : 'Non mesuré'}</strong><small>Somme des appels d’analyse comparés</small></div></article>
            </div>
            <div className="diagnostic-comparison-stage diagnostic-quality-speed-stage">
              <div className="diagnostic-section-title"><div><p className="eyebrow">QUALITÉ × VITESSE × COÛT</p><h4>Compromis entre qualité et temps</h4><p>{hasReferenceQuality ? 'Plus un point est haut, plus sa note est proche de la référence du professeur. La taille du point représente les tokens consommés.' : 'En l’absence de référence, l’axe vertical affiche la note proposée en pourcentage du barème — pas une mesure de justesse. La taille du point représente les tokens consommés.'}</p></div><span className="diagnostic-chart-legend"><i className="comparison-swatch comparison-swatch-a"></i> Essai A <i className="comparison-swatch comparison-swatch-b"></i> Essai B</span></div>
              {scatterPoints.length === 0 ? <p className="diagnostic-comparison-empty">Aucune note structurée exploitable pour tracer ce graphique.</p> : <div className="diagnostic-scatter-wrap">
                <svg className="diagnostic-scatter" viewBox="0 0 720 270" role="img" aria-label={`Graphique ${qualityMetricLabel} en fonction du temps de calcul ; taille des points proportionnelle aux tokens`}>
                  {[0,25,50,75,100].map((tick) => <g key={tick}><line x1="76" x2="666" y1={224-tick/100*170} y2={224-tick/100*170} className="diagnostic-chart-gridline" /><text x="64" y={228-tick/100*170} textAnchor="end" className="diagnostic-chart-tick">{tick}%</text><line x1={76+590*tick/100} x2={76+590*tick/100} y1="54" y2="224" className="diagnostic-chart-gridline" /><text x={76+590*tick/100} y="240" textAnchor="middle" className="diagnostic-chart-tick">{(plotMaxSeconds*tick/100).toFixed(0)} s</text></g>)}
                  <line x1="76" x2="76" y1="54" y2="224" className="diagnostic-chart-axis" /><line x1="76" x2="666" y1="224" y2="224" className="diagnostic-chart-axis" />
                  <text x="370" y="258" textAnchor="middle" className="diagnostic-chart-axis-label">Temps d’analyse (secondes) · plus rapide à gauche</text>
                  {scatterPoints.map((point) => <g key={point.key}>
                    <circle cx={point.x} cy={point.y} r={point.radius} className={point.runIndex === 0 ? 'diagnostic-scatter-point point-a' : 'diagnostic-scatter-point point-b'}><title>{point.run.model} — {point.qualityPercent?.toFixed(1)} %, {point.elapsedSeconds?.toFixed(1) ?? 'Non mesuré'} s, {point.tokens === null ? 'tokens non mesurés' : formatTokenCount(point.tokens)}</title></circle>
                    <text x={Math.min(645, point.x + point.radius + 5)} y={point.y - 8} className="diagnostic-chart-point-label">{point.run.model}</text>
                  </g>)}
                </svg>
                <div className="diagnostic-scatter-caption"><span><i className="comparison-swatch comparison-swatch-a"></i> Essai A · {selectedComparisons[0].analysisModel}</span><span><i className="comparison-swatch comparison-swatch-b"></i> Essai B · {selectedComparisons[1].analysisModel}</span><span>Surface du point ∝ tokens mesurés</span></div>
              </div>}
            </div>
            <div className="diagnostic-comparison-stage">
              <div className="diagnostic-section-title"><div><p className="eyebrow">DÉTAIL DES MODÈLES</p><h4>Qualité, coût et vitesse par modèle</h4><p>Les métriques sont calculées séparément pour chaque avis et pour l’arbitre. Une référence compatible peut être réutilisée entre les deux essais.</p></div></div>
              {modelScores.length === 0 ? <p className="diagnostic-comparison-empty">Aucune note par modèle exploitable n’a été conservée dans ces essais.</p> : <div className="diagnostic-model-score-grid">{modelScores.map((item) => <article className="diagnostic-model-score-card" key={item.record.id + item.run.kind + item.run.model}>
                <div className="diagnostic-model-score-top"><span className={item.runIndex === 0 ? 'comparison-swatch comparison-swatch-a' : 'comparison-swatch comparison-swatch-b'}></span><div><strong>{item.run.kind === 'arbitrator' ? 'Arbitre' : 'Avis indépendant'} · {item.run.model}</strong><small>Essai {item.runIndex === 0 ? 'A' : 'B'} · {item.assignmentTitle}</small></div></div>
                <div className="diagnostic-model-score-main"><strong>{item.score === null ? '—' : item.score}</strong><span>/ {item.maxPoints} points</span></div>
                <div className="diagnostic-model-score-metrics">
                  <div><span>{item.hasReference ? 'Erreur moyenne' : 'Note / barème'}</span><strong>{item.referenceComparison ? `${item.referenceComparison.meanAbsoluteError} pt` : item.score === null || item.maxPoints <= 0 ? '—' : `${(item.score/item.maxPoints*100).toFixed(1).replace('.', ',')} %`}</strong><small>{item.referenceComparison ? `${item.referenceComparison.exactMatches}/${item.referenceComparison.comparedCriteria} critères exacts` : 'Référence facultative'}</small></div>
                  <div><span>Temps</span><strong>{item.elapsedSeconds === null ? 'Non mesuré' : formatElapsed(Math.round(item.elapsedSeconds))}</strong><small>{item.usageGroup?.generationMs ? `${(item.usageGroup.generationMs > 0 ? (item.usageGroup.generatedTokens/(item.usageGroup.generationMs/1000)).toFixed(1) : '—')} tokens/s` : 'Vitesse non mesurée'}</small></div>
                  <div><span>Tokens</span><strong>{item.tokens === null ? 'Non mesurés' : formatTokenCount(item.tokens)}</strong><small>{item.run.promptTokens === undefined ? 'Entrée non mesurée' : `Entrée : ${formatTokenCount(item.run.promptTokens)}`}</small></div>
                </div>
                {item.criterionErrors.length > 0 && <details className="diagnostic-criterion-error-details"><summary>Écart par critère</summary><div className="diagnostic-criterion-error-list">{item.criterionErrors.map((criterion) => <div key={criterion.id}><span>{criterion.title}</span><strong>{criterion.modelPoints} / {criterion.maxPoints}</strong><div className="diagnostic-comparison-track"><span className="comparison-bar-b" style={{width: `${criterion.maxPoints > 0 ? criterion.error / criterion.maxPoints * 100 : 0}%`}} /></div><small>Écart à la référence : {criterion.error} pt</small></div>)}</div></details>}
              </article>)}</div>}
            </div>
          </section>;
        })()}
        <p className="hint">Les tokens sont les compteurs remontés par le serveur : entrée (prompt), sortie (générés) et total lorsqu’ils sont disponibles. Le temps par modèle correspond à la durée murale des appels, tandis que le temps de génération et de chargement sont des métriques du serveur. Les anciennes expériences sans ces métadonnées restent consultables, mais ne peuvent pas être recalculées.</p>
        <div className="timing-history-table-wrap">
          <table className="timing-history-table">
            <thead><tr><th scope="col">Comparer</th><th scope="col">Date</th><th scope="col">Modèles (lecture / analyse)</th><th scope="col">Lecture</th><th scope="col">Analyse</th><th scope="col">Total</th><th scope="col">Tokens consommés</th><th scope="col">Usage par modèle</th><th scope="col">Note du modèle</th><th scope="col">Résultat</th></tr></thead>
            <tbody>{timingHistory.map((item) => { const runs = item.diagnosticRuns ?? []; const usage = groupDiagnosticUsage(runs); const measured = runs.filter((run) => run.promptTokens !== undefined || run.generatedTokens !== undefined); const promptTokens = runs.reduce((sum, run) => sum + (run.promptTokens ?? 0), 0); const generatedTokens = runs.reduce((sum, run) => sum + (run.generatedTokens ?? 0), 0); const totalTokens = runs.reduce((sum, run) => sum + (run.totalTokens ?? 0), 0); return <tr key={item.id}>
              <td><input type="checkbox" className="diagnostic-comparison-checkbox" aria-label={`Sélectionner l’essai ${item.visionModel} / ${item.analysisModel} pour comparaison`} checked={selectedComparisonIds.includes(item.id)} disabled={!selectedComparisonIds.includes(item.id) && selectedComparisonIds.length >= 2} onChange={(event) => setSelectedComparisonIds((current) => event.target.checked ? (current.length < 2 ? [...current, item.id] : current) : current.filter((id) => id !== item.id))} /></td><td>{new Date(item.completedAt).toLocaleString()}<CorrectionExecutionDetails execution={item.execution} /></td>
              <td><strong>{item.visionModel || '—'}</strong><small>{item.analysisModel || '—'}{item.thinking ? ' · thinking' : ''}</small><small>{item.pageCount} page(s) · {item.correctionMode === 'separate' ? 'sujet séparé' : 'questions intégrées'}</small></td>
              <td>{item.readingSeconds === null ? 'Réutilisée / non mesurée' : formatElapsed(item.readingSeconds)}</td>
              <td>{item.analysisSeconds === null ? 'Non mesurée' : formatElapsed(item.analysisSeconds)}</td>
              <td><strong>{formatElapsed(item.totalSeconds)}</strong></td>
              <td>{measured.length ? <><span>Entrée : {formatTokenCount(promptTokens)}</span><small>Générés : {formatTokenCount(generatedTokens)} · Total : {formatTokenCount(totalTokens)}</small><small>{measured.length}/{runs.length} appel(s) avec métriques</small></> : 'Non fournis par le serveur pour cet essai'}</td>
              <td>{usage.length ? <details className="diagnostic-usage-details"><summary>{usage.length} groupe(s) modèle / étape</summary><div className="diagnostic-usage-groups">{usage.map((group) => <section key={group.stage + group.model}><strong>{group.model}</strong><span>{diagnosticStageLabel(group.stage)} · {group.calls} appel(s)</span><small>Temps cumulé : {formatModelTime(group.providerDurationMs)}</small><small>{group.measuredCalls ? `Tokens d’entrée : ${formatTokenCount(group.promptTokens)} · générés : ${formatTokenCount(group.generatedTokens)} · total : ${formatTokenCount(group.totalTokens)}` : 'Tokens : non fournis par le serveur pour ces appels'}</small><small>Mesures de tokens disponibles : {group.measuredCalls}/{group.calls} appel(s)</small><small>Vitesse de génération : {group.generationMs > 0 && group.generatedTokens > 0 ? (group.generatedTokens / (group.generationMs / 1000)).toFixed(2).replace('.', ',') + ' tokens/s' : 'Non mesurée'} · Chargement : {group.loadMs > 0 ? formatElapsed(Math.round(group.loadMs / 1000)) : 'Non mesuré'}</small></section>)}</div></details> : 'Aucun détail de consommation enregistré'}</td>
              <td>{item.modelScore === null ? '—' : <details className="diagnostic-score-details"><summary><strong>{item.modelScore} / {item.criterionScores.reduce((sum, criterion) => sum + criterion.maxPoints, 0)}</strong><span>Détail par barème</span></summary>{item.criterionScores.length > 0 ? <ul>{item.criterionScores.map((criterion) => <li key={criterion.criterionId}><span>{criterion.title}</span><strong>{criterion.points} / {criterion.maxPoints}</strong></li>)}</ul> : <small>Aucun détail de critère enregistré.</small>}{(item.diagnosticRuns ?? []).some((run) => run.kind !== 'vision') && <div className="diagnostic-history-runs"><strong>Essai multi-modèles · {item.diagnosticStrategy === 'arbitrate' ? 'avec arbitre' : item.diagnosticStrategy === 'compare' ? 'comparaison' : 'modèle unique'}</strong>{(item.diagnosticRuns ?? []).filter((run) => run.kind !== 'vision').map((run, index) => { const parsed = safeDiagnosticProposal(run.raw, rubric); const total = parsed?.criteria.reduce((sum, criterion) => sum + criterion.points, 0); return <div key={run.kind + run.model + index}><span>{run.kind === 'arbitrator' ? 'Arbitre' : 'Avis'} · {run.model}</span><strong>{total === undefined ? 'Sortie non exploitable' : total + ' / ' + validation.maximumPoints}</strong><small>{formatElapsed(Math.round(run.elapsedMs / 1000))}</small>{parsed && <ul>{parsed.criteria.map((criterion) => <li key={criterion.criterionId}><span>{rubric.criteria.find((entry) => entry.id === criterion.criterionId)?.title ?? criterion.criterionId}</span><strong>{criterion.points} / {rubric.criteria.find((entry) => entry.id === criterion.criterionId)?.maxPoints ?? 0}</strong></li>)}</ul>}</div>; })}</div>}</details>}</td>
              <td><span className={item.outcome === 'success' ? 'timing-outcome success' : 'timing-outcome error'}>{item.outcome === 'success' ? 'Terminée' : 'Échec'}</span></td>
            </tr>; })}</tbody>
          </table>
        </div>
        <p className="hint">Les durées sont arrondies à la seconde. Une lecture déjà en mémoire n’est pas comptée comme une nouvelle lecture ; le temps de vérification du serveur est inclus dans le total, pas dans les durées des étapes.</p>
      </section>}

        </details>
</section>
  </>;
}
