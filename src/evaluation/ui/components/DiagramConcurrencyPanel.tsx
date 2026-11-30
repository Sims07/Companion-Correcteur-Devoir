import { SharedResponsesBenchmarkDetails } from './SharedResponsesBenchmarkDetails.tsx';
import { runSharedResponsesMicrotest } from '../../application/sharedResponsesMicrotest.ts';
import type { VisualChoiceProbe } from '../../../shared/ports/visualChoiceProbe.ts';
import type { ResponsesRoundMetrics } from '../../../shared/domain/sharedResponsesContext.ts';
import { configurationCompatibility, configuredMethod, isRestricted } from '../../../shared/domain/aiConfigurationCompatibility.ts';
import { multimodalCampaignModes, multimodalPrefixModes, sharedParentPrefixMode, type MultimodalCampaignMode } from '../../../shared/domain/multimodalPrefix.ts';
import { DesignSystemSelect } from '../../../shared/ui/components/DesignSystemSelect.tsx';
import { chooseCriterionLevel, concurrencyBenchmarkProfileKey, concurrencyProfileKey } from '../../../shared/domain/concurrencyCalibration.ts';
import { useEffect, useRef, useState } from 'react';
import { criterionLevels, type CriterionWorkerLevel } from '../../../shared/domain/criterionConcurrency.ts';
import type { AiModelConfiguration, AiModelProfile } from '../../../shared/domain/aiModelProfiles.ts';
import { downloadJson } from '../../../shared/ui/downloadJson.ts';
import type { GradingProvider, OllamaSettings } from '../../../correction/api/index.ts';
import type { ImageInput } from '../../../shared/domain/imageInput.ts';
import { SCIENTIFIC_DIAGRAM_FIXTURES } from '../../domain/scientificDiagramFixtures.ts';
import { measureDiagramConcurrency, orderedDiagnosticVariants, diagnosticVariants, diagramBenchmarkLevels, diagramBenchmarkPlan, sharedHybridBenchmarkIssue, type DiagramConcurrencySample } from '../../application/diagramConcurrencyBenchmark.ts';
import { prepareBundledDiagramFile } from './ScientificDiagramProtocolPanel.tsx';

const prefixModeLabels: Record<MultimodalCampaignMode, string> = {
  parallel: 'Parallèle immédiat',
  'first-useful': 'Première unité seule, puis parallèle',
  sequential: 'Séquentiel à préfixe stable',
  'shared-parent-parallel': 'Parallèle avec contexte mère partagé — Responses',
};

const engineFields = {
  version: 'Version de LM Studio', runtime: 'Moteur (Metal, MLX…)', speculative: 'Décodage spéculatif',
  assistant: 'Modèle assistant', unifiedKv: 'Unified KV Cache', checkpoints: 'Context Checkpoints',
  kvQuantization: 'Quantification K/V', engineContext: 'Taille de contexte effective', engineThinking: 'Thinking effectif',
  peakMemory: 'Pic mémoire serveur (Go)',
} as const;
type EngineNotes = Partial<Record<keyof typeof engineFields, string>>;

interface Props {
  visible: boolean; busy: boolean; setRunning: (active: boolean) => void; profiles: AiModelProfile[];
  onSharedContextVerification?: (configuration: AiModelConfiguration, passed: boolean) => void;
  prepare: (files: File[]) => Promise<ImageInput[]>;
  probeVisualChoice?: VisualChoiceProbe;
  provider: (settings: OllamaSettings) => GradingProvider;
}

export function DiagramConcurrencyPanel({ visible, busy, profiles, prepare, provider, probeVisualChoice, setRunning, onSharedContextVerification }: Props) {
  const [selected, select] = useState('');
  const [decisionProfileId, setDecisionProfileId] = useState('');
  const [campaign, setCampaign] = useState<string>();
  const [selectedCase, setSelectedCase] = useState('all');
  const [zoom, setZoom] = useState(false);
  const [engineNotes, setEngineNotes] = useState<EngineNotes>({});
  const [prefixRun, setPrefixRun] = useState<{ planned: number; configuration: object; outcome: string }>();
  const order = useRef(0);
  const [repetitions, setRepetitions] = useState(3);
  const [engine, setEngine] = useState('');
  const [runMetadata, setRunMetadata] = useState({ engine: '', repetitions: 3 });
  const [limitOverride, setLimit] = useState<CriterionWorkerLevel>();
  const [subcriterionMode, setSubcriterionMode] = useState(false);
  const [microtest, setMicrotest] = useState<{ model: string; passed: boolean; rounds: ResponsesRoundMetrics[] }>();
  const [status, setStatus] = useState('');
  const [started, setStarted] = useState<number | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [samples, setSamples] = useState<DiagramConcurrencySample[]>([]);
  const [model, setModel] = useState('');
  const [profileKey, setProfileKey] = useState('');
  const [memory, setMemory] = useState<Record<number, string>>({});
  const controller = useRef<AbortController | null>(null);
  const modelOf = (config: AiModelConfiguration) => (config.generativeModel ?? config.analysisModel).trim();
  const canBenchmark = (p: AiModelProfile) => configuredMethod(p.configuration) === 'generative' && Boolean(modelOf(p.configuration));
  const canShare = (p: AiModelProfile) => configurationCompatibility(p.configuration, { path: 'laboratory' }).sharedContext.status === 'experimental';
  const profile = profiles.find(p => p.id === selected) ?? profiles.find(canBenchmark) ?? profiles[0];
  const hybrid = profile && configuredMethod(profile.configuration) === 'hybrid-choice';
  const sharedContext = profile && configurationCompatibility(profile.configuration, { path: 'laboratory' }).sharedContext;
  const decisionProfile = profiles.find(p => p.id === decisionProfileId);
  const decisionSettings = decisionProfile?.configuration ?? profile?.configuration;
  const hybridIssue = hybrid && profile ? sharedHybridBenchmarkIssue(profile.configuration) ??
    (!probeVisualChoice ? 'La sonde décisionnelle est indisponible.' :
      decisionProfile && !canShare(decisionProfile) ? 'Le profil décisionnel doit utiliser Responses sur un serveur local.' : undefined)
    : undefined;
  const compatible = profile && canShare(profile) && (hybrid ? !hybridIssue : canBenchmark(profile));
  const selectedCampaign = campaign ?? (compatible && (hybrid || profile.configuration.sharedResponsesLab) ? 'shared' : 'calibration');
  const diagnosticMode = selectedCampaign === 'diagnostic';
  const targeted = selectedCampaign === 'targeted';
  const sharedOnly = selectedCampaign === 'shared';
  const runnable = profile && (sharedOnly ? compatible : canBenchmark(profile));
  const requestedLevel = profile?.configuration.criterionConcurrency;
  const profileLevel = requestedLevel === 'auto' ? 4 : requestedLevel ?? 4;
  const requestedLimit = limitOverride ?? (sharedOnly && (hybrid || profile?.configuration.sharedResponsesLab) ? profileLevel : 4);
  const limit = sharedOnly ? Math.min(requestedLimit, 8) as CriterionWorkerLevel : requestedLimit;
  const decisionCap = decisionProfile?.configuration.criterionConcurrency;
  const activeLimit = hybrid && sharedOnly
    ? Math.min(8, limit, decisionCap === 'auto' ? 4 : decisionCap ?? 8) as CriterionWorkerLevel : limit;
  const casesAvailable = ['A', 'B', 'C', 'D', 'E'];
  const plan = diagramBenchmarkPlan(activeLimit, targeted);
  const prefixMode = selectedCampaign === 'prefix' || sharedOnly;
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (started === null) return;
    const timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [started]);

  async function preflight() {
    if (!profile || !compatible || busy || controller.current) return;
    const task = new AbortController();
    controller.current = task;
    const rounds: ResponsesRoundMetrics[] = [];
    const model = modelOf(profile.configuration);
    setRunning(true); setStarted(Date.now()); setSeconds(0); setMicrotest(undefined);
    try {
      await runSharedResponsesMicrotest({ ...profile.configuration, analysisModel: model }, task.signal, setStatus, round => rounds.push(round));
      setMicrotest({ model, passed: true, rounds });
      onSharedContextVerification?.(profile.configuration, true);
      setStatus('Microtest réussi. L’image et les branches ont été vérifiées.');
    } catch (error) {
      setMicrotest({ model, passed: false, rounds });
      if (!task.signal.aborted) onSharedContextVerification?.(profile.configuration, false);
      setStatus(task.signal.aborted ? 'Microtest arrêté.' : 'Échec du microtest · ' + (error instanceof Error ? error.message : String(error)));
    } finally {
      controller.current = null; setStarted(null); setRunning(false);
    }
  }

  async function run() {
    if (!profile || !runnable || busy || controller.current || (sharedOnly && !compatible)) return;
    const task = new AbortController();
    controller.current = task;
    const config = profile.configuration;
    const groups = diagnosticMode ? 4 : plan.groups;
    const leafMode = prefixMode || (!diagnosticMode && subcriterionMode);
    const modesForRun: readonly MultimodalCampaignMode[] = sharedOnly ? [sharedParentPrefixMode] : compatible ? multimodalCampaignModes : multimodalPrefixModes;
    const caseIds = sharedOnly && selectedCase !== 'all' ? [selectedCase] : casesAvailable.slice(0, 3);
    const generationModel = modelOf(config);
    const decisionModel = decisionSettings ? modelOf(decisionSettings) : generationModel;
    const useZoom = sharedOnly && zoom;
    const planned = caseIds.length * modesForRun.length;
    const offset = order.current;
    if (prefixMode) {
      order.current++;
      setPrefixRun({ planned, outcome: 'running', configuration: {
        companionVersion: import.meta.env.VITE_APP_VERSION, revision: import.meta.env.VITE_EVALUATION_REVISION,
        ...(sharedOnly ? { provider: 'LM Studio', api: 'Responses', cacheState: 'unknown' } : {}),
        sampling: { temperature: config.analysisTemperature, topP: config.analysisTopP },
        inspectionBudget: { perLeaf: config.smartZoomBudget ?? 2, perCopy: config.smartZoomCopyBudget ?? 12,
          rejections: config.smartZoomRejections ?? 2, concurrency: config.inspectionConcurrency ?? 2 },
        ...Object.fromEntries(Object.entries(engineNotes).filter(([key, value]) => key !== 'peakMemory' && value.trim())),
        generationTokenLimit: config.gradingOutputTokens,
        thinking: config.omitReasoningParameter ? 'provider-default' : config.analysisThinking ? config.analysisReasoningEffort : 'none',
        contextLength: config.contextLength, concurrency: activeLimit, requestedConcurrency: requestedLimit, zoom: useZoom, caseIds, modes: modesForRun,
        requestedMethod: hybrid ? 'hybrid-choice' : 'generative', generationModel,
        ...(hybrid ? { decisionModel, decisionApi: 'Responses', generationApi: 'Responses' } : {}),
      } });
    }
    const setPrefixOutcome = (outcome: string) => setPrefixRun(previous => previous && { ...previous, outcome });
    const settings = { ...config, analysisModel: generationModel, multimodalPrefixMode: undefined, criterionConcurrency: undefined, thinking: config.analysisThinking, thinkingLevel: config.analysisThinking ? config.analysisReasoningEffort : undefined,
      diagnosticStrategy: 'single' as const, criterionByCriterion: true };
    const hybridSettings = hybrid && decisionSettings && probeVisualChoice ? {
      generation: settings,
      decision: { ...settings, ...decisionSettings, analysisModel: decisionModel, smartZoom: false, multimodalPrefixMode: 'parallel' as const },
      createDecisionProvider: () => provider({ ...decisionSettings, analysisModel: decisionModel, smartZoom: false }),
      probe: probeVisualChoice,
    } : undefined;
    setRunning(true); setStarted(Date.now()); setSeconds(0); setStatus('Préparation des images de référence…');
    setSamples([]); setMemory({}); setModel(generationModel);
    if (prefixMode) setEngineNotes(previous => ({ ...previous, peakMemory: undefined }));
    setRunMetadata({ engine: engine.trim(), repetitions });
    const rows: DiagramConcurrencySample[] = [];
    try {
      setProfileKey(concurrencyBenchmarkProfileKey(config, groups) + (leafMode ? ':subcriterion' : ''));
      const cases = [];
      for (const fixture of SCIENTIFIC_DIAGRAM_FIXTURES.filter(f => caseIds.includes(f.id))) {
        task.signal.throwIfAborted();
        cases.push({ fixture, images: await prepare([await prepareBundledDiagramFile(fixture.id, sharedOnly && fixture.id === 'D' ? 1800 : undefined)]) });
      }
      if (prefixMode) {
        for (const [index, { fixture, images }] of cases.entries()) {
          const start = (index + offset) % modesForRun.length;
          const modes = [...modesForRun.slice(start), ...modesForRun.slice(0, start)];
          for (const mode of modes) {
            task.signal.throwIfAborted();
            const progress = (n: number) => setStatus('Cas ' + fixture.id + ' · ' + prefixModeLabels[mode] + ' · ' + n + '/19 unités traitées');
            progress(0);
            const row = await measureDiagramConcurrency(fixture, images, mode === 'sequential' ? 1 : activeLimit,
              () => provider({ ...settings, multimodalPrefixMode: mode === sharedParentPrefixMode ? 'parallel' : mode, smartZoom: useZoom }),
              task.signal, progress, groups, undefined, true, mode, useZoom,
              event => setStatus('Cas ' + fixture.id + ' · ' + (event.phase === 'creating' ? 'Création du contexte mère…' :
                event.phase === 'rebuilding' ? 'Reconstruction du contexte mère…' : 'Repli vers les requêtes indépendantes')),
              { smartZoomCopyBudget: config.smartZoomCopyBudget, smartZoomRejections: config.smartZoomRejections,
                inspectionConcurrency: config.inspectionConcurrency }, hybridSettings);
            task.signal.throwIfAborted();
            rows.push(row); setSamples([...rows]);
          }
        }
        const successful = rows.every(row => row.prefixExperiment?.successful);
        setPrefixOutcome(successful ? 'completed' : 'failed');
        setStatus(successful ? 'Comparaison des préfixes terminée.' : 'Comparaison terminée avec des échecs ou des replis. Les résultats disponibles peuvent être exportés.');
        return;
      }
      if (diagnosticMode || plan.warmup) {
        setStatus('Préchauffage du modèle…');
        const warmup = await measureDiagramConcurrency(cases[0]!.fixture, cases[0]!.images, 1, () => provider(settings), task.signal, () => {}, groups, undefined, leafMode);
        if (warmup.errors.length) throw new Error(warmup.errors.join(' · '));
      }
      if (diagnosticMode) {
        for (let repetition = 1; repetition <= repetitions; repetition++) {
          for (const [caseIndex, { fixture, images }] of cases.entries()) {
            for (const variant of orderedDiagnosticVariants(repetition, caseIndex)) {
              task.signal.throwIfAborted();
              const progress = (n: number) => setStatus('Répétition ' + repetition + '/' + repetitions + ' · Cas ' + fixture.id + ' · ' + variant.id + ' · ' + n + '/4 groupes terminés');
              progress(0);
              const row = await measureDiagramConcurrency(fixture, images, variant.level, () => provider(settings), task.signal, progress, 4, { variant, repetition });
              task.signal.throwIfAborted();
              rows.push(row); setSamples([...rows]);
            }
          }
        }
        setStatus('Diagnostic terminé. Aucun réglage automatique modifié.');
        return;
      }
      for (const level of plan.levels) {
        for (const { fixture, images } of cases) {
          const progress = (n: number) => setStatus('Cas ' + fixture.id + ' · concurrence ' + level + ' · ' + n + '/' + (leafMode ? 19 : groups) + ' unités traitées');
          progress(0);
          const row = await measureDiagramConcurrency(fixture, images, level, () => provider(settings), task.signal, progress, groups, undefined, leafMode);
          task.signal.throwIfAborted();
          rows.push(row); setSamples([...rows]);
        }
      }
      if (!plan.calibrate || leafMode) {
        setStatus('Comparaison terminée. Aucun réglage automatique modifié.');
        return;
      }
      const calibrationRows = rows.flatMap(row => {
        const level = criterionLevels.find(value => value === row.level);
        return level === undefined ? [] : [{ ...row, level }];
      });
      const recommendation = chooseCriterionLevel(calibrationRows);
      try {
        localStorage.setItem(concurrencyProfileKey(config, groups), String(recommendation));
        setStatus('Comparaison terminée. Mode automatique pour ce profil · ' + recommendation + ' critère(s) simultané(s).');
      } catch { setStatus('Comparaison terminée. Enregistrement local du niveau automatique indisponible.'); }
    } catch (error) {
      if (prefixMode) setPrefixOutcome(task.signal.aborted ? 'cancelled' : 'failed');
      setStatus(task.signal.aborted ? 'Comparaison arrêtée.' : 'Échec de la comparaison · ' + String(error));
    } finally { controller.current = null; setStarted(null); setRunning(false); }
  }
  if (!visible) return null;
  return <section id="diagram-multimodal-cache" tabIndex={-1} className="panel" aria-label="Parallélisme des schémas">
    <h3>Cache multimodal et contexte partagé</h3>
    {!prefixMode && <p>Cas A, B et C · 19 sous-critères par copie. {!diagnosticMode && subcriterionMode ? 'Le vrai moteur de correction traite chaque sous-critère indépendamment.' : !diagnosticMode && plan.groups > 4 ? 'Les 19 sous-critères sont répartis en ' + plan.groups + ' groupes identiques à tous les niveaux de cette campagne.' : 'Chaque niveau traite les quatre critères du barème de référence.'}</p>}
    <label>Profil de correction <DesignSystemSelect value={profile?.id ?? ''} disabled={started !== null} onChange={e => {
      const next = profiles.find(p => p.id === e.target.value);
      select(e.target.value); setDecisionProfileId(''); setSamples([]); setStatus('');
      if (next && configuredMethod(next.configuration) === 'hybrid-choice') setCampaign('shared');
    }}>
      {profiles.length === 0 && <option value="">Aucun profil enregistré</option>}
      {profiles.map(p => <option key={p.id} value={p.id}>{p.name}{canBenchmark(p) || configuredMethod(p.configuration) === 'hybrid-choice' ? '' : ' · incompatible'}</option>)}</DesignSystemSelect></label>
    <label>Campagne <DesignSystemSelect value={selectedCampaign} disabled={started !== null} onChange={e => {
      const value = e.target.value;
      setCampaign(value);
      setSamples([]); setStatus('');
    }}>
      <option value="calibration" disabled={hybrid}>Comparer les niveaux (calibration)</option>
      <option value="targeted" disabled={hybrid}>Tester un seul niveau</option>
      <option value="prefix" disabled={hybrid}>Comparer les préfixes multimodaux</option>
      <option value="shared" disabled={!compatible}>Tester le contexte mère partagé</option>
      <option value="diagnostic" disabled={hybrid}>Diagnostic qualité du parallélisme</option>
    </DesignSystemSelect></label>
    {!diagnosticMode && !prefixMode && <label>Granularité du benchmark <DesignSystemSelect value={subcriterionMode ? 'subcriterion' : 'groups'} disabled={started !== null} onChange={e => { setSubcriterionMode(e.target.value === 'subcriterion'); setSamples([]); setStatus(''); }}>
      <option value="groups">Groupes historiques (4, 8 ou 16)</option>
      <option value="subcriterion">Moteur de correction · 19 sous-critères</option>
    </DesignSystemSelect></label>}
    {!diagnosticMode && !prefixMode && <p>{subcriterionMode ? 'Chaque appel reçoit toutes les images, même à ×1. Les mesures ne remplacent pas les calibrations historiques.' : 'Le niveau 1 conserve la conversation séquentielle ; les niveaux parallèles renvoient les images à chaque groupe, sans contexte partagé. Les anciennes calibrations ne sont pas réutilisées.'} {targeted ? 'Test direct sans préchauffage ni calibration automatique.' : !plan.calibrate && !subcriterionMode ? 'Campagne expérimentale à 16 groupes, sans calibration automatique.' : ''}</p>}
    {prefixMode && <p>19 sous-critères par cas synthétique. La durée inclut la préparation du contexte mère ou la première unité utile. L’ordre tourne entre les cas et les relances.</p>}
    {profile && !runnable && <p>{hybridIssue ?? (hybrid ? 'Sélectionnez la campagne du contexte mère partagé.' : 'Ce benchmark nécessite un modèle génératif renseigné sans sonde logprobs.')}</p>}
    {sharedContext && isRestricted(sharedContext) && <p>{sharedContext.explanation}</p>}
    {sharedOnly && <>
      <label>Schéma <DesignSystemSelect aria-label="Schéma" value={selectedCase} disabled={started !== null} onChange={e => setSelectedCase(e.target.value)}>
        <option value="all">A, B et C</option>{casesAvailable.map(id => <option key={id} value={id}>Schéma {id}{id === 'D' ? ' (haute résolution)' : ''}</option>)}
      </DesignSystemSelect></label>
      {hybrid && <label>Profil décisionnel <DesignSystemSelect value={decisionProfileId} disabled={started !== null}
        onChange={e => { setDecisionProfileId(e.target.value); setSamples([]); setStatus(''); }}>
        <option value="">Même profil que le génératif</option>
        {profiles.filter(p => p.id !== profile.id && canShare(p)).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </DesignSystemSelect></label>}
      {profile && <p>{hybrid ? 'Hybride décisionnel + génératif' : 'Génératif'} · LM Studio Responses local ·
        {' '}{modelOf(profile.configuration)} (génératif)
        {hybrid && decisionSettings && ' · ' + modelOf(decisionSettings) + ' (décisionnel) · ×' + activeLimit + (zoom ? ' · zoom activé' : ' · zoom désactivé')}
      </p>}
      <label><input type="checkbox" checked={zoom} disabled={started !== null} onChange={e => setZoom(e.target.checked)} /> Activer le zoom intelligent</label>

    </>}
    {prefixMode && <details><summary>Configuration et mesures du moteur</summary>
      {Object.entries(engineFields).map(([key, label]) => <label key={key}>{label}
        <input value={engineNotes[key as keyof EngineNotes] ?? ''} disabled={started !== null}
          onChange={e => setEngineNotes(previous => ({ ...previous, [key]: e.target.value }))} />
      </label>)}
    </details>}
    {diagnosticMode ? <>
      <p>Diagnostic uniquement : mêmes images, barème et profil. Aucun changement du niveau automatique. Ordre des variantes alterné.</p>
      <p>{diagnosticVariants.map(v => v.id + ' : ' + v.label).join(' · ')}</p>
      <label>Répétitions par cas et variante <DesignSystemSelect value={repetitions} disabled={started !== null} onChange={e => setRepetitions(Number(e.target.value))}>
        <option value={1}>1 (exploratoire)</option><option value={3}>3</option><option value={5}>5</option>
      </DesignSystemSelect></label>
      <label>Moteur d’exécution (déclaration manuelle) <input value={engine} disabled={started !== null} onChange={e => setEngine(e.target.value)} placeholder="Ex. oMLX, version…" /></label>
    </> : <label>{targeted ? 'Niveau à tester' : 'Concurrence maximale'} <DesignSystemSelect value={limit} disabled={started !== null} onChange={e => setLimit(Number(e.target.value) as CriterionWorkerLevel)}>
      {(sharedOnly ? criterionLevels : diagramBenchmarkLevels).map(n => <option key={n}>{n}</option>)}</DesignSystemSelect></label>}
    <button className="primary-button" disabled={!runnable || busy || started !== null || (sharedOnly && !compatible)} onClick={() => void run()}>{sharedOnly ? 'Lancer le test du contexte mère' : prefixMode ? 'Comparer les préfixes' : diagnosticMode ? 'Lancer le diagnostic qualité' : targeted ? 'Lancer le test ciblé' : 'Comparer les niveaux de concurrence'}</button>
    {prefixMode && compatible && !hybrid && <button className="secondary-button" disabled={busy || started !== null}
      onClick={() => void preflight()}>Vérifier les branches et le zoom</button>}
    {microtest && prefixMode && <button onClick={() => downloadJson(microtest, 'companion-microtest-contexte-partage.json')}>Exporter le microtest JSON</button>}
    {started !== null && <button onClick={() => controller.current?.abort()}>Arrêter la comparaison</button>}
    <p role="status">{status} {started !== null && seconds + ' s'}</p>
    {!!samples.length && <><h4>{model}</h4><table><thead><tr>{[...(diagnosticMode ? ['Variante / répétition'] : prefixMode ? ['Stratégie'] : []), 'Cas', 'Plafond / pic client', 'Durée', 'Tokens/s cumulés', 'Décisions exactes / 19', ...(prefixMode ? ['Requêtes / images originales', 'Cache déclaré'] : []), ...(samples.some(s => s.prefixExperiment?.hybrid) ? ['Décisionnel'] : []), 'Erreurs'].map(h => <th key={h}>{h}</th>)}</tr></thead>
      <tbody>{samples.map(s => <tr key={s.caseId + ':' + (s.diagnostic?.variant ?? s.prefixExperiment?.mode ?? s.level) + ':' + (s.diagnostic?.repetition ?? 0)}>{diagnosticMode && <td>{s.diagnostic?.variant} / {s.diagnostic?.repetition}</td>}{s.prefixExperiment && <td>{prefixModeLabels[s.prefixExperiment.mode]}</td>}<td>{s.caseId}</td><td>{s.level} / {s.peak}</td><td>{(s.durationMs / 1000).toFixed(1)} s</td>
      <td>{s.tokensPerSecond?.toFixed(1) ?? 'Indisponible'}</td><td>{s.exact} ({s.measured} évaluées)</td>{prefixMode && <>
        <td>{s.prefixExperiment?.responses ? s.prefixExperiment.responses.requests + ' / ' + s.prefixExperiment.responses.originalImages : 'Indisponible'}</td>
        <td>{s.prefixExperiment?.responses?.cachedPromptTokens ?? 'Indisponible'}</td>
      </>}{s.prefixExperiment?.hybrid && <td>{s.prefixExperiment.hybrid.decisionCalls} appels · {s.prefixExperiment.hybrid.accepted} décisions acceptées · {s.prefixExperiment.hybrid.fallbacks} replis</td>}<td>{s.errors.join(' · ') || '0'}</td></tr>)}</tbody></table>
      {samples.map((sample, index) => <SharedResponsesBenchmarkDetails key={index} sample={sample} />)}
      {!diagnosticMode && !prefixMode && <><p>Pic mémoire du processus modèle, à relever sur le serveur pendant chaque série.</p>
      {Array.from(new Set(samples.map(s => s.level))).map(n => <label key={n}>Niveau {n} (Go) <input type="number" min="0" step="any" value={memory[n] ?? ''} onChange={e => setMemory({ ...memory, [n]: e.target.value })}/></label>)}
      </>}
      <button onClick={() => downloadJson(prefixMode ? { schemaVersion: 3, model, ...prefixRun, complete: samples.length === prefixRun?.planned,
        ...(engineNotes.peakMemory?.trim() ? { peakMemoryGB: engineNotes.peakMemory.trim() } : {}), samples } : diagnosticMode ? { schemaVersion: 1, model, profileKey, engine: runMetadata.engine || null, repetitions: runMetadata.repetitions, complete: samples.length === runMetadata.repetitions * 15, samples } : { schemaVersion: 2, model, profileKey, parallelContextMode: 'independent', sequentialContextMode: samples[0]?.granularity === 'subcriterion' ? 'independent' : 'cumulative', samples, peakMemoryGB: memory }, prefixMode ? 'companion-prefixes-multimodaux.json' : diagnosticMode ? 'companion-parallelisme-diagnostic.json' : 'companion-parallelisme.json')}>Exporter la comparaison JSON</button></>}
  </section>;
}
