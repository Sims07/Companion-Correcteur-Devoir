import { useExperimentTransports } from '../ExperimentTransportsContext.tsx';
import { aiSchedulingLabels, aiSchedulingModes, aiSchedulingPlan, summarizeAiScheduling } from '../../domain/aiSchedulingCampaign.ts';
import type { AiCallScheduling } from '../../../shared/domain/aiCallScheduling.ts';
import type { VisualLogprobProbe } from '../../../shared/ports/visualLogprobProbe.ts';
import { AiCallTimeline, AiWaveTimeline } from '../../../shared/ui/components/AiWaveTimeline.tsx';
import { compareHybridLeaves, compareSharedMeasurements, comparisonStrategies, sharedComparisonPlan, type CacheProtocol, type ComparisonStrategy, type SharedComparisonJob } from '../../domain/sharedResponsesCampaign.ts';
import { SharedResponsesBenchmarkDetails } from './SharedResponsesBenchmarkDetails.tsx';
import { runSharedResponsesMicrotest } from '../../application/sharedResponsesMicrotest.ts';
import type { VisualChoiceProbe } from '../../../shared/ports/visualChoiceProbe.ts';
import { campaignRound } from '../../domain/sharedResponsesBenchmarkMetrics.ts';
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
import { aiTransport } from '../../../shared/domain/lmStudioTransport.ts';
import { prepareBundledDiagramFile } from './ScientificDiagramProtocolPanel.tsx';

const prefixModeLabels: Record<MultimodalCampaignMode, string> = {
  parallel: 'Parallèle immédiat',
  'first-useful': 'Première unité seule, puis parallèle',
  sequential: 'Séquentiel à préfixe stable',
  'shared-parent-parallel': 'Parallèle avec contexte mère partagé — Responses',
};

const engineFields = {
  version: 'Version du serveur', quantization: 'Quantification des poids', runtime: 'Moteur (Metal, MLX…)', speculative: 'Décodage spéculatif',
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
  probeVisualLogprobs?: VisualLogprobProbe;
  provider: (settings: OllamaSettings) => GradingProvider;
}

export function DiagramConcurrencyPanel({ visible, busy, profiles, prepare, provider, probeVisualChoice, probeVisualLogprobs, setRunning, onSharedContextVerification }: Props) {
  const { sendZoom } = useExperimentTransports();
  const [selected, select] = useState('');
  const [decisionProfileId, setDecisionProfileId] = useState('');
  const [campaign, setCampaign] = useState<string>();
  const [selectedCase, setSelectedCase] = useState('all');
  const [zoom, setZoom] = useState(false);
  const [schedulingModes, setSchedulingModes] = useState<AiCallScheduling[]>([...aiSchedulingModes]);
  const [schedulingLevels, setSchedulingLevels] = useState<CriterionWorkerLevel[]>([1, 2, 4, 8]);
  const [schedulingCache, setSchedulingCache] = useState<CacheProtocol>('unknown');
  const [schedulingContext, setSchedulingContext] = useState<'independent' | 'shared'>('independent');
  const [schedulingLeaves, setSchedulingLeaves] = useState(true);
  const [extendedLimit, setExtendedLimit] = useState(false);
  const [schedulingRows, setSchedulingRows] = useState<(ReturnType<typeof aiSchedulingPlan>[number] & { sample: DiagramConcurrencySample })[]>([]);
  const [schedulingSnapshot, setSchedulingSnapshot] = useState<{ plan: ReturnType<typeof aiSchedulingPlan>; settings: object }>();
  const [comparisonCases, setComparisonCases] = useState<string[]>(['A', 'B', 'C']);
  const [strategies, setStrategies] = useState<ComparisonStrategy['id'][]>(['A', 'B', 'C', 'D']);
  const [comparisonLevels, setComparisonLevels] = useState<CriterionWorkerLevel[]>([8]);
  const [cacheProtocol, setCacheProtocol] = useState<CacheProtocol>('unknown');
  const [coldConfirmed, setColdConfirmed] = useState(false);
  const [comparisonMeta, setComparisonMeta] = useState<{ plan: SharedComparisonJob[]; cache: CacheProtocol; warmups: number }>();
  const [comparisonRows, setComparisonRows] = useState<{ job: SharedComparisonJob; sample: DiagramConcurrencySample }[]>([]);
  const [engineNotes, setEngineNotes] = useState<EngineNotes>({});
  const [prefixRun, setPrefixRun] = useState<{ planned: number; configuration: object; outcome: string }>();
  const order = useRef(0);
  const [repetitions, setRepetitions] = useState(3);
  const [engine, setEngine] = useState('');
  const [runMetadata, setRunMetadata] = useState({ engine: '', repetitions: 3 });
  const [limitOverride, setLimit] = useState<CriterionWorkerLevel>();
  const [subcriterionMode, setSubcriterionMode] = useState(false);
  const [microtest, setMicrotest] = useState<{ model: string; passed: boolean; rounds: ReturnType<typeof campaignRound>[] }>();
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
  const comparative = selectedCampaign === 'shared-comparison';
  const schedulingCampaign = selectedCampaign === 'scheduling';
  const schedulingShared = schedulingCampaign && schedulingContext === 'shared' && Boolean(compatible);
  const logprobs = profile && configuredMethod(profile.configuration) === 'hybrid-logprobs';
  const extendedAvailable = extendedLimit && !profile?.configuration.apiCompatible && !hybrid && !logprobs;
  const schedulingOptions: readonly CriterionWorkerLevel[] = extendedAvailable ? diagramBenchmarkLevels : criterionLevels;
  const schedulingCap = decisionProfile?.configuration.criterionConcurrency;
  const schedulingPlan = schedulingCampaign ? aiSchedulingPlan(comparisonCases,
    schedulingLevels.filter(level => schedulingOptions.includes(level) &&
      (!hybrid || level <= (schedulingCap === 'auto' ? 4 : schedulingCap ?? 8))),
    schedulingModes, repetitions, order.current) : [];
  const sharedOnly = selectedCampaign === 'shared' || comparative;
  const runnable = profile && (schedulingCampaign
    ? (hybrid ? Boolean(compatible) : logprobs ? Boolean(probeVisualLogprobs) : canBenchmark(profile)) && schedulingPlan.length > 0
    : sharedOnly ? compatible && (!comparative || Boolean(hybrid)) : canBenchmark(profile));
  const schedulingIssue = schedulingCampaign && schedulingCache === 'cold-confirmed' &&
    (schedulingPlan.length !== 1 || !coldConfirmed)
    ? 'Pour mesurer à froid, sélectionnez un seul essai et confirmez la réinitialisation du cache.' : undefined;
  const requestedLevel = profile?.configuration.criterionConcurrency;
  const profileLevel = requestedLevel === 'auto' ? 4 : requestedLevel ?? 4;
  const requestedLimit = limitOverride ?? (sharedOnly && (hybrid || profile?.configuration.sharedResponsesLab) ? profileLevel : 4);
  const limit = sharedOnly ? Math.min(requestedLimit, 8) as CriterionWorkerLevel : requestedLimit;
  const decisionCap = decisionProfile?.configuration.criterionConcurrency;
  const activeLimit = hybrid && sharedOnly
    ? Math.min(8, limit, decisionCap === 'auto' ? 4 : decisionCap ?? 8) as CriterionWorkerLevel : limit;
  const comparisonPlan = comparative ? sharedComparisonPlan(comparisonStrategies.filter(variant => strategies.includes(variant.id)),
    comparisonLevels, comparisonCases, repetitions, order.current) : [];
  const comparisonCap = decisionCap === 'auto' ? 4 : decisionCap ?? 8;
  const exceedsDecisionCap = strategies.some(id => id === 'C' || id === 'D') && comparisonLevels.some(level => level > comparisonCap);
  const comparisonIssue = !comparative ? undefined
    : !comparisonPlan.length ? 'Sélectionnez au moins une stratégie, un schéma et un niveau.'
    : exceedsDecisionCap ? 'Le profil décisionnel limite les stratégies hybrides à ×' + comparisonCap + '.'
    : cacheProtocol === 'cold-confirmed' && comparisonPlan.length !== 1
      ? 'Choisissez une stratégie, un schéma, un niveau et une répétition pour mesurer le premier essai après réinitialisation.'
    : cacheProtocol === 'cold-confirmed' && !coldConfirmed ? 'Confirmez la réinitialisation du cache sur le serveur.' : undefined;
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
    const rounds: ReturnType<typeof campaignRound>[] = [];
    const start = performance.now();
    const model = modelOf(profile.configuration);
    setRunning(true); setStarted(Date.now()); setSeconds(0); setMicrotest(undefined);
    try {
      await runSharedResponsesMicrotest({ ...profile.configuration, analysisModel: model }, task.signal, setStatus,
        round => rounds.push(campaignRound(round, start)), sendZoom, undefined,
        hybrid && decisionSettings && probeVisualChoice ? {
          config: { ...decisionSettings, analysisModel: modelOf(decisionSettings) }, probe: probeVisualChoice,
        } : undefined);
      setMicrotest({ model, passed: true, rounds });
      onSharedContextVerification?.(profile.configuration, true);
      setStatus(hybrid ? 'Microtest forcé réussi. Décision, repli, branches et recadrage vérifiés.'
        : 'Microtest réussi. L’image et les branches ont été vérifiées.');
    } catch (error) {
      setMicrotest({ model, passed: false, rounds });
      if (!task.signal.aborted) onSharedContextVerification?.(profile.configuration, false);
      setStatus(task.signal.aborted ? 'Microtest arrêté.' : 'Échec du microtest · ' + (error instanceof Error ? error.message : String(error)));
    } finally {
      controller.current = null; setStarted(null); setRunning(false);
    }
  }

  async function run() {
    if (!profile || !runnable || comparisonIssue || schedulingIssue || busy || controller.current || (sharedOnly && !compatible)) return;
    const task = new AbortController();
    controller.current = task;
    const config = profile.configuration;
    const groups = diagnosticMode ? 4 : plan.groups;
    const leafMode = schedulingCampaign ? schedulingLeaves || schedulingShared || !!hybrid : prefixMode || (!diagnosticMode && subcriterionMode);
    const modesForRun: readonly MultimodalCampaignMode[] = sharedOnly ? [sharedParentPrefixMode] : compatible ? multimodalCampaignModes : multimodalPrefixModes;
    const caseIds = comparative || schedulingCampaign ? comparisonCases : sharedOnly && selectedCase !== 'all' ? [selectedCase] : casesAvailable.slice(0, 3);
    const generationModel = modelOf(config);
    const decisionModel = decisionSettings ? modelOf(decisionSettings) : generationModel;
    const zoomSettings = { smartZoomCopyBudget: config.smartZoomCopyBudget, smartZoomRejections: config.smartZoomRejections,
      inspectionConcurrency: config.inspectionConcurrency };
    const useZoom = sharedOnly && zoom;
    const planned = comparative ? comparisonPlan.length : caseIds.length * modesForRun.length;
    const plannedCache = comparative ? cacheProtocol : 'unknown';
    setColdConfirmed(false);
    setComparisonRows([]);
    setComparisonMeta(comparative ? { plan: comparisonPlan, cache: cacheProtocol, warmups: 0 } : undefined);
    const offset = order.current;
    if (prefixMode) {
      order.current++;
      setPrefixRun({ planned, outcome: 'running', configuration: {
        companionVersion: import.meta.env.VITE_APP_VERSION, revision: import.meta.env.VITE_EVALUATION_REVISION,
        ...(sharedOnly ? { provider: 'LM Studio', api: 'Responses', cacheState: plannedCache } : {}),
        sampling: { temperature: config.analysisTemperature, topP: config.analysisTopP },
        inspectionBudget: { perLeaf: config.smartZoomBudget ?? 2, perCopy: config.smartZoomCopyBudget ?? 12,
          rejections: config.smartZoomRejections ?? 2, concurrency: config.inspectionConcurrency ?? 2 },
        ...Object.fromEntries(Object.entries(engineNotes).filter(([key, value]) => key !== 'peakMemory' && value.trim())),
        generationTokenLimit: config.gradingOutputTokens,
        thinking: config.omitReasoningParameter ? 'provider-default' : config.analysisThinking ? config.analysisReasoningEffort : 'none',
        contextLength: config.contextLength, caseIds, modes: modesForRun,
        ...(comparative ? { concurrencyLevels: comparisonLevels, repetitions }
          : { concurrency: activeLimit, requestedConcurrency: requestedLimit, zoom: useZoom }),
        requestedMethod: comparative ? 'comparison' : hybrid ? 'hybrid-choice' : 'generative', generationModel,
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
        cases.push({ fixture, images: await prepare([await prepareBundledDiagramFile(fixture.id, (sharedOnly || schedulingShared) && fixture.id === 'D' ? 1800 : undefined)]) });
      }
      if (schedulingCampaign) {
        order.current++;
        const context = schedulingShared ? sharedParentPrefixMode : 'parallel';
        setSchedulingRows([]);
        setSchedulingSnapshot({ plan: schedulingPlan, settings: {
          context, method: configuredMethod(config), zoom, granularity: leafMode ? 'subcriterion' : 'criterion',
          cache: schedulingCache, repetitions, provider: config.apiCompatible ? 'API compatible OpenAI' : 'Ollama',
          transport: aiTransport(config.apiCompatible, config.endpoint), model: generationModel,
          ...(hybrid ? { decisionModel } : {}),
          thinking: config.omitReasoningParameter ? 'provider-default' : config.analysisThinking ? config.analysisReasoningEffort : 'none',
          temperature: config.analysisTemperature, topP: config.analysisTopP, topK: config.analysisTopK,
          generationTokenLimit: config.gradingOutputTokens, contextLength: config.contextLength, engineNotes,
        } });
        const measured: typeof schedulingRows = [];
        const casesById = new Map(cases.map(item => [item.fixture.id as string, item]));
        for (const job of schedulingPlan) {
          task.signal.throwIfAborted();
          const item = casesById.get(job.caseId)!;
          const label = aiSchedulingLabels[job.mode] + ' · ×' + job.level + ' · schéma ' + job.caseId + ' · répétition ' + job.repetition;
          const runJob = (warmup: boolean) => measureDiagramConcurrency(item.fixture, item.images, job.level,
            () => provider({ ...settings, multimodalPrefixMode: 'parallel', smartZoom: zoom }),
            task.signal, n => { if (!warmup) setStatus(label + ' · ' + n + '/' + (leafMode ? 19 : 4) + ' unités traitées'); },
            4, undefined, leafMode, context, zoom, undefined, zoomSettings, hybridSettings, !warmup, {
              mode: job.mode, repetition: job.repetition,
              onWave: warmup ? undefined : wave => {
                if (wave.finishedAt === undefined) setStatus(label + ' · vague ' + wave.number + ' · ' + wave.calls.length + ' appels actifs');
              },
              logprobs: logprobs && probeVisualLogprobs ? { settings, probe: probeVisualLogprobs } : undefined,
            });
          if (schedulingCache === 'warm') {
            setStatus('Préchauffage · ' + label);
            const warmup = await runJob(true);
            if (warmup.errors.length) throw new Error('Le préchauffage a échoué · ' + label);
          }
          setStatus(label);
          const sample = await runJob(false);
          measured.push({ ...job, sample });
          setSchedulingRows([...measured]);
          task.signal.throwIfAborted();
        }
        setStatus('Comparaison des ordonnancements terminée.');
        return;
      }
      if (comparative) {
        const compared: typeof comparisonRows = [];
        const casesById = new Map(cases.map(item => [item.fixture.id as string, item]));
        for (const job of comparisonPlan) {
          task.signal.throwIfAborted();
          const { fixture, images } = casesById.get(job.caseId)!;
          const runJob = (progress: (n: number) => void, preserveOnStop = false) =>
            measureDiagramConcurrency(fixture, images, job.level,
              () => provider({ ...settings, multimodalPrefixMode: 'parallel', smartZoom: job.strategy.zoom }),
              task.signal, progress, groups, undefined, true, sharedParentPrefixMode, job.strategy.zoom, undefined,
              zoomSettings, job.strategy.hybrid ? hybridSettings : undefined, preserveOnStop);
          const label = job.strategy.label + ' · ×' + job.level + ' · schéma ' + job.caseId;
          if (plannedCache === 'warm') {
            setStatus('Préchauffage · ' + label);
            const warmup = await runJob(() => {});
            if (!warmup.prefixExperiment?.successful) throw new Error('Le préchauffage a échoué · ' + label);
            setComparisonMeta(previous => previous && { ...previous, warmups: previous.warmups + 1 });
          }
          const progress = (n: number) => setStatus(label + ' · répétition ' + job.repetition + ' · ' + n + '/19 unités traitées');
          progress(0);
          const sample = await runJob(progress, true);
          if (!task.signal.aborted || sample.measured > 0) {
            compared.push({ job, sample });
            setComparisonRows([...compared]);
          }
          task.signal.throwIfAborted();
        }
        const successful = compared.every(row => row.sample.prefixExperiment?.successful);
        setPrefixOutcome(successful ? 'completed' : 'failed');
        setStatus(successful ? 'Comparaison des stratégies terminée.' : 'Comparaison terminée avec des échecs. Résultats disponibles à l’export.');
        return;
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
              zoomSettings, hybridSettings, sharedOnly);
            if (!task.signal.aborted || row.measured > 0) {
              rows.push(row); setSamples([...rows]);
            }
            task.signal.throwIfAborted();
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
    {!prefixMode && !schedulingCampaign && <p>Cas A, B et C · 19 sous-critères par copie. {!diagnosticMode && subcriterionMode ? 'Le vrai moteur de correction traite chaque sous-critère indépendamment.' : !diagnosticMode && plan.groups > 4 ? 'Les 19 sous-critères sont répartis en ' + plan.groups + ' groupes identiques à tous les niveaux de cette campagne.' : 'Chaque niveau traite les quatre critères du barème de référence.'}</p>}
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
      <option value="scheduling">Comparer les stratégies d’ordonnancement IA</option>
      <option value="calibration" disabled={hybrid}>Comparer les niveaux (calibration)</option>
      <option value="targeted" disabled={hybrid}>Tester un seul niveau</option>
      <option value="prefix" disabled={hybrid}>Comparer les préfixes multimodaux</option>
      <option value="shared" disabled={!compatible}>Tester le contexte mère partagé</option>
      <option value="shared-comparison" disabled={!compatible || !hybrid}>Comparer les stratégies du contexte mère</option>
      <option value="diagnostic" disabled={hybrid}>Diagnostic qualité du parallélisme</option>
    </DesignSystemSelect></label>
    {!schedulingCampaign && !diagnosticMode && !prefixMode && <label>Granularité du benchmark <DesignSystemSelect value={subcriterionMode ? 'subcriterion' : 'groups'} disabled={started !== null} onChange={e => { setSubcriterionMode(e.target.value === 'subcriterion'); setSamples([]); setStatus(''); }}>
      <option value="groups">Groupes historiques (4, 8 ou 16)</option>
      <option value="subcriterion">Moteur de correction · 19 sous-critères</option>
    </DesignSystemSelect></label>}
    {!schedulingCampaign && !diagnosticMode && !prefixMode && <p>{subcriterionMode ? 'Chaque appel reçoit toutes les images, même à ×1. Les mesures ne remplacent pas les calibrations historiques.' : 'Le niveau 1 conserve la conversation séquentielle ; les niveaux parallèles renvoient les images à chaque groupe, sans contexte partagé. Les anciennes calibrations ne sont pas réutilisées.'} {targeted ? 'Test direct sans préchauffage ni calibration automatique.' : !plan.calibrate && !subcriterionMode ? 'Campagne expérimentale à 16 groupes, sans calibration automatique.' : ''}</p>}
    {prefixMode && <p>19 sous-critères par cas synthétique. La durée inclut la préparation du contexte mère ou la première unité utile. L’ordre tourne entre les cas et les relances.</p>}
    {profile && !runnable && <p>{hybridIssue ?? (hybrid ? 'Sélectionnez la campagne du contexte mère partagé.' : 'Ce benchmark nécessite un modèle génératif renseigné sans sonde logprobs.')}</p>}
    {sharedContext && isRestricted(sharedContext) && <p>{sharedContext.explanation}</p>}
    {sharedOnly && <>
      {!comparative && <label>Schéma <DesignSystemSelect aria-label="Schéma" value={selectedCase} disabled={started !== null} onChange={e => setSelectedCase(e.target.value)}>
        <option value="all">A, B et C</option>{casesAvailable.map(id => <option key={id} value={id}>Schéma {id}{id === 'D' ? ' (haute résolution)' : ''}</option>)}
      </DesignSystemSelect></label>}
      {hybrid && <label>Profil décisionnel <DesignSystemSelect value={decisionProfileId} disabled={started !== null}
        onChange={e => { setDecisionProfileId(e.target.value); setSamples([]); setStatus(''); }}>
        <option value="">Même profil que le génératif</option>
        {profiles.filter(p => p.id !== profile.id && canShare(p)).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </DesignSystemSelect></label>}
      {profile && <p>{hybrid ? 'Hybride décisionnel + génératif' : 'Génératif'} · LM Studio Responses local ·
        {' '}{modelOf(profile.configuration)} (génératif)
        {hybrid && decisionSettings && ' · ' + modelOf(decisionSettings) + ' (décisionnel)' + (comparative ? '' : ' · ×' + activeLimit + (zoom ? ' · zoom activé' : ' · zoom désactivé'))}
      </p>}
      {!comparative && <label><input type="checkbox" checked={zoom} disabled={started !== null} onChange={e => setZoom(e.target.checked)} /> Activer le zoom intelligent</label>}

    </>}
    {(prefixMode || schedulingCampaign) && <details><summary>Configuration et mesures du moteur</summary>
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
    </> : !comparative && !schedulingCampaign && <label>{targeted ? 'Niveau à tester' : 'Concurrence maximale'} <DesignSystemSelect value={limit} disabled={started !== null} onChange={e => setLimit(Number(e.target.value) as CriterionWorkerLevel)}>
      {(sharedOnly ? criterionLevels : diagramBenchmarkLevels).map(n => <option key={n}>{n}</option>)}</DesignSystemSelect></label>}
    {comparative && <p>Le budget et la concurrence des inspections suivent les réglages du profil de correction.</p>}
    {comparative && <fieldset disabled={started !== null}>
      <legend>Configurations à mesurer</legend>
      <div>{comparisonStrategies.map(strategy => <label key={strategy.id}><input type="checkbox"
        checked={strategies.includes(strategy.id)} onChange={e => setStrategies(previous => e.target.checked
          ? [...previous, strategy.id] : previous.filter(id => id !== strategy.id))} /> {strategy.label}</label>)}</div>
      <div>{casesAvailable.map(id => <label key={id}><input type="checkbox"
        checked={comparisonCases.includes(id)} onChange={e => setComparisonCases(previous => e.target.checked
          ? [...previous, id] : previous.filter(value => value !== id))} /> Schéma {id}</label>)}</div>
      <div>{criterionLevels.map(level => <label key={level}><input type="checkbox"
        checked={comparisonLevels.includes(level)} onChange={e => setComparisonLevels(previous => e.target.checked
          ? [...previous, level] : previous.filter(value => value !== level))} /> Concurrence ×{level}</label>)}</div>
      <label>Répétitions <DesignSystemSelect aria-label="Répétitions" value={repetitions} onChange={e => setRepetitions(Number(e.target.value))}>
        <option value={1}>1</option><option value={3}>3</option><option value={5}>5</option>
      </DesignSystemSelect></label>
      <label>État initial du cache <DesignSystemSelect value={cacheProtocol} onChange={e => {
        setCacheProtocol(e.target.value as CacheProtocol); setColdConfirmed(false);
      }}>
        <option value="unknown">État du cache non vérifié</option>
        <option value="warm">Préchauffer chaque configuration</option>
        <option value="cold-confirmed">Cache réinitialisé manuellement</option>
      </DesignSystemSelect></label>
      {cacheProtocol === 'cold-confirmed' && <label><input type="checkbox" checked={coldConfirmed}
        onChange={e => setColdConfirmed(e.target.checked)} /> J’ai réinitialisé le cache de ce modèle dans LM Studio.</label>}
      {comparisonIssue && <p>{comparisonIssue}</p>}
    </fieldset>}
    {schedulingCampaign && <fieldset disabled={started !== null}>
      <legend>Configurations à mesurer</legend>
      <div>{aiSchedulingModes.map(mode => <label key={mode}><input type="checkbox" checked={schedulingModes.includes(mode)}
        onChange={e => setSchedulingModes(previous => e.target.checked ? [...previous, mode] : previous.filter(item => item !== mode))} />
        {aiSchedulingLabels[mode]}</label>)}</div>
      <div>{casesAvailable.map(id => <label key={id}><input type="checkbox" checked={comparisonCases.includes(id)}
        onChange={e => setComparisonCases(previous => e.target.checked ? [...previous, id] : previous.filter(item => item !== id))} /> Schéma {id}</label>)}</div>
      <div>{schedulingOptions.map(level => <label key={level}><input type="checkbox" checked={schedulingLevels.includes(level)}
        onChange={e => setSchedulingLevels(previous => e.target.checked ? [...previous, level] : previous.filter(item => item !== level))} /> Concurrence ×{level}</label>)}</div>
      {!profile?.configuration.apiCompatible && <label><input type="checkbox" checked={extendedLimit} onChange={e => setExtendedLimit(e.target.checked)} />
        Mon serveur Ollama accepte les niveaux expérimentaux ×12 et ×16</label>}
      <label>Contexte des requêtes <DesignSystemSelect value={schedulingShared ? 'shared' : 'independent'}
        onChange={e => setSchedulingContext(e.target.value === 'shared' ? 'shared' : 'independent')}>
        <option value="independent">Requêtes indépendantes</option>
        <option value="shared" disabled={!compatible}>Contexte mère partagé</option>
      </DesignSystemSelect></label>
      <label><input type="checkbox" checked={schedulingLeaves || schedulingShared || !!hybrid} disabled={schedulingShared || !!hybrid}
        onChange={e => setSchedulingLeaves(e.target.checked)} /> Corriger par sous-critère</label>
      <label><input type="checkbox" checked={zoom} onChange={e => setZoom(e.target.checked)} /> Activer le zoom intelligent</label>
      <label>Répétitions <DesignSystemSelect value={repetitions} onChange={e => setRepetitions(Number(e.target.value))}>
        <option value={1}>1</option><option value={3}>3</option><option value={5}>5</option>
      </DesignSystemSelect></label>
      <label>État initial du cache <DesignSystemSelect value={schedulingCache} onChange={e => {
        setSchedulingCache(e.target.value as CacheProtocol); setColdConfirmed(false);
      }}>
        <option value="unknown">État du cache non vérifié</option><option value="warm">Préchauffer chaque configuration</option>
        <option value="cold-confirmed">Cache réinitialisé manuellement</option>
      </DesignSystemSelect></label>
      {schedulingCache === 'cold-confirmed' && <label><input type="checkbox" checked={coldConfirmed}
        onChange={e => setColdConfirmed(e.target.checked)} /> J’ai réinitialisé le cache du modèle sur le serveur.</label>}
      {schedulingIssue && <p>{schedulingIssue}</p>}
    </fieldset>}
    <button className="primary-button" disabled={Boolean(comparisonIssue || schedulingIssue) || !runnable || busy || started !== null || (sharedOnly && !compatible)} onClick={() => void run()}>{schedulingCampaign ? 'Comparer les ordonnancements' : comparative ? 'Comparer les stratégies' : sharedOnly ? 'Lancer le test du contexte mère' : prefixMode ? 'Comparer les préfixes' : diagnosticMode ? 'Lancer le diagnostic qualité' : targeted ? 'Lancer le test ciblé' : 'Comparer les niveaux de concurrence'}</button>
    {prefixMode && compatible && <button className="secondary-button" disabled={busy || started !== null}
      onClick={() => void preflight()}>{hybrid ? 'Vérifier l’hybride et le zoom (microtest forcé)' : 'Vérifier les branches et le zoom'}</button>}
    {microtest && prefixMode && <button onClick={() => downloadJson(microtest, 'companion-microtest-contexte-partage.json')}>Exporter le microtest JSON</button>}
    {started !== null && <button onClick={() => controller.current?.abort()}>Arrêter la comparaison</button>}
    <p role="status">{status} {started !== null && seconds + ' s'}</p>
    {comparative && !!comparisonRows.length && comparisonMeta && <SharedResponsesComparison rows={comparisonRows} plan={comparisonMeta.plan}
      onExport={summary => downloadJson({ schemaVersion: 3, model, ...prefixRun, protocol: comparisonMeta, summary,
        complete: comparisonRows.length === comparisonMeta.plan.length && !comparisonRows.some(row => row.sample.prefixExperiment?.cancelled), samples: comparisonRows }, 'companion-strategies-contexte-mere.json')} />}
    {schedulingCampaign && schedulingSnapshot && schedulingRows.length > 0 &&
      <AiSchedulingResults rows={schedulingRows} snapshot={schedulingSnapshot} />}
    {!schedulingCampaign && !comparative && !!samples.length && <><h4>{model}</h4><table><thead><tr>{[...(diagnosticMode ? ['Variante / répétition'] : prefixMode ? ['Stratégie'] : []), 'Cas', 'Plafond / pic client', 'Durée', 'Tokens/s cumulés', 'Décisions exactes / 19', ...(prefixMode ? ['Requêtes / images originales', 'Cache déclaré'] : []), ...(samples.some(s => s.prefixExperiment?.hybrid) ? ['Décisionnel'] : []), 'Erreurs'].map(h => <th key={h}>{h}</th>)}</tr></thead>
      <tbody>{samples.map(s => <tr key={s.caseId + ':' + (s.diagnostic?.variant ?? s.prefixExperiment?.mode ?? s.level) + ':' + (s.diagnostic?.repetition ?? 0)}>{diagnosticMode && <td>{s.diagnostic?.variant} / {s.diagnostic?.repetition}</td>}{s.prefixExperiment && <td>{prefixModeLabels[s.prefixExperiment.mode]}</td>}<td>{s.caseId}</td><td>{s.level} / {s.peak}</td><td>{(s.durationMs / 1000).toFixed(1)} s</td>
      <td>{s.tokensPerSecond?.toFixed(1) ?? 'Indisponible'}</td><td>{s.exact} ({s.measured} évaluées)</td>{prefixMode && <>
        <td>{s.prefixExperiment?.responses ? s.prefixExperiment.responses.requests + ' / ' + s.prefixExperiment.responses.originalImages : 'Indisponible'}</td>
        <td>{s.prefixExperiment?.responses?.cachedPromptTokens ?? 'Indisponible'}</td>
      </>}{s.prefixExperiment?.hybrid && <td>{s.prefixExperiment.hybrid.decisionCalls} appels · {s.prefixExperiment.hybrid.accepted} décisions acceptées · {s.prefixExperiment.hybrid.fallbacks} replis</td>}<td>{s.errors.join(' · ') || '0'}</td></tr>)}</tbody></table>
      {samples.map((sample, index) => <SharedResponsesBenchmarkDetails key={index} sample={sample} />)}
      {!schedulingCampaign && !diagnosticMode && !prefixMode && <><p>Pic mémoire du processus modèle, à relever sur le serveur pendant chaque série.</p>
      {Array.from(new Set(samples.map(s => s.level))).map(n => <label key={n}>Niveau {n} (Go) <input type="number" min="0" step="any" value={memory[n] ?? ''} onChange={e => setMemory({ ...memory, [n]: e.target.value })}/></label>)}
      </>}
      <button onClick={() => downloadJson(prefixMode ? { schemaVersion: 3, model, ...prefixRun, complete: samples.length === prefixRun?.planned && !samples.some(sample => sample.prefixExperiment?.cancelled),
        ...(engineNotes.peakMemory?.trim() ? { peakMemoryGB: engineNotes.peakMemory.trim() } : {}), samples } : diagnosticMode ? { schemaVersion: 1, model, profileKey, engine: runMetadata.engine || null, repetitions: runMetadata.repetitions, complete: samples.length === runMetadata.repetitions * 15, samples } : { schemaVersion: 2, model, profileKey, parallelContextMode: 'independent', sequentialContextMode: samples[0]?.granularity === 'subcriterion' ? 'independent' : 'cumulative', samples, peakMemoryGB: memory }, prefixMode ? 'companion-prefixes-multimodaux.json' : diagnosticMode ? 'companion-parallelisme-diagnostic.json' : 'companion-parallelisme.json')}>Exporter la comparaison JSON</button></>}
  </section>;
}

function SharedResponsesComparison({ rows, plan, onExport }: {
  rows: { job: SharedComparisonJob; sample: DiagramConcurrencySample }[];
  plan: SharedComparisonJob[];
  onExport: (summary: ReturnType<typeof compareSharedMeasurements> & { hybridComparison: ReturnType<typeof compareHybridLeaves> }) => void;
}) {
  const summary = compareSharedMeasurements(plan, rows.flatMap(({ job, sample }) => {
    const experiment = sample.prefixExperiment;
    if (!experiment?.successful || experiment.totalAbsoluteDeviation === null || !experiment.responses) return [];
    return [{ ...job, durationMs: sample.durationMs, exact: sample.exact,
      absoluteDeviation: experiment.totalAbsoluteDeviation, images: experiment.responses.originalImages + experiment.responses.crops }];
  }));
  const hybridComparison = compareHybridLeaves(rows.flatMap(({ job, sample }) => {
    const result = sample.prefixExperiment;
    return result?.successful && result.leaves ? [{ job, leaves: result.leaves }] : [];
  }));
  const outcomes = hybridComparison.flatMap(item => item.outcomes);
  const seconds = (ms: number) => (ms / 1000).toFixed(2);
  return <>
    <h4>Résultats par stratégie</h4>
    <table><thead><tr><th>Configuration</th><th>Mesures valides</th><th>Moyenne / médiane (s)</th>
      <th>Min / max (s)</th><th>Exactes / 19</th><th>Écart cumulé</th><th>Images par copie</th></tr></thead>
      <tbody>{summary.rows.map(row => <tr key={row.configuration}>
        <td>{row.configuration} · {comparisonStrategies.find(strategy => strategy.id === row.configuration[0])?.label}</td><td>{row.count} / {row.planned}</td>
        <td>{seconds(row.averageMs)} / {seconds(row.medianMs)}</td><td>{seconds(row.minMs)} / {seconds(row.maxMs)}</td>
        <td>{row.exact.toFixed(1)}</td><td>{row.deviation.toFixed(2)}</td><td>{row.images.toFixed(1)}</td>
      </tr>)}</tbody>
    </table>
    {summary.fastest.length > 0 && <dl>
      <dt>Plus rapide</dt><dd>{summary.fastest.join(', ')}</dd>
      <dt>Plus précise</dt><dd>{summary.mostAccurate.join(', ')}</dd>
      <dt>Compromis vitesse et qualité</dt><dd>{summary.tradeoffs.join(', ')}</dd>
      <dt>Moins de transmissions d’images</dt><dd>{summary.fewestImages.join(', ')}</dd>
    </dl>}
    {!!outcomes.length && <details><summary>Écarts de l’hybride par rapport au génératif</summary>
      <table><thead><tr><th>Parcours</th><th>Améliorés</th><th>Identiques</th><th>Dégradés</th></tr></thead>
        <tbody>{(['decision', 'fallback'] as const).map(path => <tr key={path}>
          <td>{path === 'decision' ? 'Décisions rapides' : 'Replis génératifs'}</td>
          {['improved', 'equal', 'degraded'].map(effect => <td key={effect}>{outcomes.filter(row => row.path === path && row.effect === effect).length}</td>)}
        </tr>)}</tbody>
      </table>
    </details>}
    {rows.map(({ job, sample }) => <SharedResponsesBenchmarkDetails
      key={job.strategy.id + ':' + job.caseId + ':' + job.level + ':' + job.repetition} sample={sample} />)}
    <button onClick={() => onExport({ ...summary, hybridComparison })}>Exporter les stratégies JSON</button>
  </>;
}

function AiSchedulingResults({ rows, snapshot }: {
  rows: (ReturnType<typeof aiSchedulingPlan>[number] & { sample: DiagramConcurrencySample })[];
  snapshot: { plan: ReturnType<typeof aiSchedulingPlan>; settings: object };
}) {
  const summary = summarizeAiScheduling(snapshot.plan, rows);
  const seconds = (ms: number | null) => ms === null ? '—' : (ms / 1000).toFixed(2);
  return <>
    <h4>Résultats d’ordonnancement</h4>
    <table><thead><tr><th>Mode</th><th>Niveau</th><th>Essais valides / prévus</th><th>Moyenne / médiane (s)</th>
      <th>Min / max (s)</th><th>Exactes / 19</th><th>Écart cumulé</th><th>Incomplètes</th><th>Échecs</th></tr></thead>
      <tbody>{summary.map(row => <tr key={row.mode + row.level}>
        <td>{aiSchedulingLabels[row.mode]}</td><td>×{row.level}</td><td>{row.valid} / {row.planned}</td>
        <td>{seconds(row.meanMs)} / {seconds(row.medianMs)}</td><td>{seconds(row.minMs)} / {seconds(row.maxMs)}</td>
        <td>{row.exact?.toFixed(1) ?? '—'}</td><td>{row.absoluteDeviation?.toFixed(2) ?? '—'}</td><td>{row.incomplete}</td><td>{row.failures}</td>
      </tr>)}</tbody>
    </table>
    {rows.map(row => {
      const trace = row.sample.scheduling;
      if (!trace?.calls.length) return null;
      const { metrics } = trace;
      return <details key={row.mode + row.caseId + row.level + row.repetition}>
        <summary>{aiSchedulingLabels[row.mode]} · schéma {row.caseId} · ×{row.level} · essai {row.repetition}</summary>
        <p>{trace.calls.length} appels · {metrics.imageCount} images · {row.sample.exact}/19 exactes
          {' · ' + (metrics.tokensPerSecond?.toFixed(1) ?? '—') + ' tokens/s'}
          {' · ' + metrics.repairs + ' réparations · ' + metrics.retries + ' reprises · ' + metrics.zooms + ' recadrages transmis'}</p>
        {row.sample.errors.length > 0 && <p>{row.sample.errors.join(' · ')}</p>}
        {trace.waves.length ? <AiWaveTimeline waves={trace.waves} />
          : <AiCallTimeline calls={[...trace.calls].sort((a, b) => a.enqueuedAt - b.enqueuedAt)} />}
      </details>;
    })}
    <button type="button" onClick={() => downloadJson({ schemaVersion: 1, ...snapshot, summary,
      complete: rows.length === snapshot.plan.length && rows.every(row => !row.sample.scheduling?.cancelled), samples: rows },
    'companion-ordonnancement-ia.json')}>Exporter l’ordonnancement JSON</button>
  </>;
}
