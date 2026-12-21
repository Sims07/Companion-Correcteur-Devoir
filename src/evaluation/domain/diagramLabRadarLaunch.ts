import { decisionHybridDiagramMethod } from '../../correction/api/index.ts';
import { inspectionStrategies, isInspectionStrategy, supportsInspectionStrategy, type InspectionStrategy } from './inspectionStrategies.ts';
import { isLogprobRadarMethod } from './logprobRadar.ts';
import { canUseHybridVisualLogprobs } from '../../shared/domain/hybridVisualLogprobs.ts';
import { canTryVisualDecision } from '../../shared/domain/decisionModelCapabilities.ts';
import { supportsLocalSystemOne } from '../../shared/domain/lmStudioTransport.ts';
import { BLIND_GRAPH_PROMPT_VARIANTS, type BlindGraphPromptVariant } from './scientificDiagramBlindGraph.ts';
import { isNativeDecisionModel } from '../../correction/api/index.ts';
import { isLoopbackPilotEndpoint } from './pilotEvaluationProtocol.ts';
import type { DiagramMethodSelection } from './scientificDiagramProtocol.ts';
import { buildDiagramLabRadar, diagnoseGraphRadarMeasurement, diagnoseUnmeasuredRadarAxis, radarAxesFor, observationRadarProtocol, type RadarAxisId, type RadarCandidate, type RadarModelConfiguration, type RadarRankedCandidate, type RadarGrouping } from './diagramLabRadar.ts';
import type { DiagramLabArchiveEntry } from './diagramLabHistory.ts';
import type { ScienceMethod } from './radarTimeline.ts';
import type { RadarResumeSlot } from './radarCampaignResume.ts';

export type RadarTestProtocol = 'reference' | 'arrows' | 'semantic' | 'graph';

/** Find the exact successful radar batteries whose selected evidence lacks
 * provider-native timings, rather than repeatedly testing an unrelated A/B/C. */
export function untimedRadarProtocols(
  candidate: RadarCandidate, entries: readonly DiagramLabArchiveEntry[],
): RadarTestProtocol[] {
  const protocols: RadarTestProtocol[] = ['reference', 'arrows', 'semantic', 'graph'];
  return protocols.filter((protocol) => candidate.axes.coverage.evidence.some((source) => {
    if (source.protocol !== protocol) return false;
    const entry = entries.find((row) => row.id === source.reportId);
    if (!entry || !('cases' in entry.report)) return false;
    const runs = entry.report.cases.flatMap((testCase) =>
      testCase.experiments.filter((run) => run.model?.trim() === candidate.id));
    return runs.some((run) => {
      const native = 'providerDurationMs' in run ? run.providerDurationMs : null;
      const client = 'clientDurationMs' in run ? run.clientDurationMs : null;
      return !([native, client].some(duration =>
        typeof duration === 'number' && Number.isFinite(duration) && duration >= 0));
    });
  }));
}
export interface RadarTestStep {
  protocol: RadarTestProtocol;
  repetitions: 1 | 3 | 5;
  method: DiagramMethodSelection;
  promptMode: 'standard' | 'guided';
  graphVariant: BlindGraphPromptVariant;
  zoom: boolean;
  /** Exact slots to recover in a previously checkpointed fixture campaign. */
  resume?: { reportId: string; createdAt: string; profileId: string; slots: RadarResumeSlot[] };
}
export interface RadarMissingTestRequest {
  trial?: import('./radarTimeline.ts').RadarTrial;
  id: number;
  axis: RadarAxisId;
  profileId: string;
  profileName: string;
  /** Exact LLM under evaluation, distinct from the saved profile ID. */
  modelId?: string;
  steps: RadarTestStep[];
}

const ALL_METHODS: DiagramMethodSelection[] = [
  ...Object.keys(inspectionStrategies) as InspectionStrategy[],
  'graph-first-v1', 'direct-image-generative', 'direct-image-batch',
  'direct-image-generative-thinking', 'direct-image-systemone',
  'direct-image-logprobs', 'direct-image-hybrid', 'direct-image-hybrid-zoom', decisionHybridDiagramMethod,
];

/** Map a missing skill to the exact existing automatic test families.
 * Robustness has two independent requirements: semantic judgments and blind
 * graph observations. A stability test needs a complete >=3-repeat series. */
export function planMissingRadarAxis(
  candidate: RadarCandidate,
  axis: RadarAxisId,
  grouping: RadarGrouping,
  entries: readonly DiagramLabArchiveEntry[] = [],
): Omit<RadarMissingTestRequest, 'id'> | null {
  if (candidate.axes[axis].value !== null || !radarAxesFor(candidate).some(item => item.id === axis)) return null;

  const variant = grouping === 'method' ? candidate.id.split('\u0000').slice(1) : [];
  const methodName = variant[0] ?? '';
  const isGraphMethod = methodName.startsWith('blind-graph');
  let gradingMethod: DiagramMethodSelection = 'compare';
  if (grouping === 'method' && !isGraphMethod && ALL_METHODS.includes(methodName as DiagramMethodSelection)) {
    gradingMethod = methodName as DiagramMethodSelection;
  } else if (grouping === 'profile') {
    gradingMethod = ALL_METHODS.find((entry) =>
      candidate.methods.some((label) => label === entry || label.startsWith(entry + ' ·'))) ?? 'compare';
  }
  const promptMode = (grouping === 'method' ? variant[1] : null) === 'guided' ? 'guided' : 'standard';
  const graphVariant = (grouping === 'method' ? variant[1] : null) ?? '';
  const graphConfig: BlindGraphPromptVariant =
    BLIND_GRAPH_PROMPT_VARIANTS.some(value => value === graphVariant)
      ? graphVariant as BlindGraphPromptVariant : 'pixel-arrows';
  const zoom = methodName === 'blind-graph-zoom';
  const graphRecovery = grouping === 'model' ? diagnoseGraphRadarMeasurement(entries, candidate.id) : null;

  let protocols: RadarTestProtocol[];
  switch (axis) {
    case 'graphics': protocols = ['reference']; break;
    case 'arrows': protocols = ['arrows']; break;
    case 'precision': protocols = ['arrows']; break; // D/E provides accuracy on all 38 expected decisions.
    case 'biology': protocols = [candidate.observationOnly ? 'reference' : 'semantic']; break;
    case 'relations': protocols = ['graph']; break;
    case 'robustness': {
      const semanticMissing = candidate.axes.biology.value === null;
      const graphMissing = candidate.axes.relations.value === null;
      protocols = [
        ...(semanticMissing ? ['semantic' as const] : []),
        ...(graphMissing ? ['graph' as const] : []),
      ];
      if (!protocols.length) protocols = ['semantic', 'graph']; // insufficient valid evidence: retest both
      break;
    }
    case 'stability': {
      // Repeating an already-measured family minimizes time spent on unrelated protocols.
      const existing: RadarTestProtocol =
        candidate.axes.graphics.value !== null ? 'reference'
        : candidate.axes.arrows.value !== null ? 'arrows'
        : candidate.axes.biology.value !== null ? 'semantic'
        : candidate.axes.relations.value !== null ? 'graph' : 'reference';
      protocols = [existing];
      break;
    }
    case 'coverage':
      protocols = [candidate.axes.graphics.value !== null ? 'reference'
        : candidate.axes.arrows.value !== null ? 'arrows'
        : candidate.axes.biology.value !== null ? 'semantic'
        : candidate.axes.relations.value !== null ? 'graph' : 'reference'];
      break;
    case 'speed':
      protocols = untimedRadarProtocols(candidate, entries);
      if (!protocols.length) protocols = [candidate.axes.graphics.value !== null ? 'reference'
        : candidate.axes.arrows.value !== null ? 'arrows'
        : candidate.axes.biology.value !== null ? 'semantic'
        : candidate.axes.relations.value !== null ? 'graph' : 'reference'];
      break;
  }

  // A finished six-image graph cannot be 'completed' by silently repeating
  // exactly the same model, method and pixels. Only a different second
  // reading is proposed, and only once; other missing axes remain runnable.
  if (graphRecovery?.kind === 'exhausted' || graphRecovery?.kind === 'unusable') {
    protocols = protocols.filter((protocol) => protocol !== 'graph');
  }
  if (candidate.observationOnly) protocols = protocols.filter(observationRadarProtocol);
  if (!protocols.length) return null;

  if (grouping === 'method') {
    // An independent graph runner cannot manufacture grading evidence, nor
    // can a grading method be credited with another algorithm's graph results.
    if (protocols.some((p) => (p === 'graph') !== isGraphMethod)) return null;
    if (!isGraphMethod && !ALL_METHODS.includes(methodName as DiagramMethodSelection)) return null;
  }

  return {
    axis,
    profileId: candidate.profileId,
    profileName: candidate.name,
    steps: protocols.map((protocol) => ({
      protocol, repetitions: axis === 'stability' ? 3 : 1,
      method: gradingMethod, promptMode,
      graphVariant: protocol === 'graph' ? graphConfig : 'baseline',
      zoom: protocol === 'graph' ? zoom || graphRecovery?.kind === 'retry' : zoom,
    })),
  };
}

export const RADAR_TEST_PROTOCOL_NAMES: Record<RadarTestProtocol, string> = {
  reference: 'Qualité graphique A/B/C', arrows: 'Traits de rappel D/E',
  semantic: 'Biologie S0–S5', graph: 'Graphe S0–S5',
};

export function radarPlanDescription(steps: readonly RadarTestStep[]) {
  return steps.map((step) => RADAR_TEST_PROTOCOL_NAMES[step.protocol] +
    ' · ' + step.repetitions + ' passage' + (step.repetitions > 1 ? 's' : '')).join(' puis ');
}

/** Assemble the smallest useful campaign for a model's missing radar axes.
 * Deduplicate protocols: one three-pass reference run can measure both quality
 * and stability, while semantic + graph evidence are both needed for robustness.
 * Missing/invalid observations remain missing after the campaign. */
export function planRadarModelEvaluation(
  candidate: RadarCandidate,
  entries: readonly DiagramLabArchiveEntry[] = [],
): Omit<RadarMissingTestRequest, 'id'> | null {
  const missing = radarAxesFor(candidate).filter((axis) => candidate.axes[axis.id].value === null);
  if (!missing.length) return null;

  const steps = new Map<RadarTestProtocol, RadarTestStep>();
  const order: RadarTestProtocol[] = ['reference', 'arrows', 'semantic', 'graph'];

  // First plan the tests needed for actual missing axes. When stability is
  // missing too, repeat ONE of those already-needed batteries three times.
  // The old planner chose an unrelated previously measured protocol for
  // stability (e.g. D/E x3 alongside A/B/C x1), wasting tests and leaving
  // the radar incomplete if the first battery failed.
  for (const axis of missing.filter((item) => item.id !== 'stability')) {
    const plan = planMissingRadarAxis(candidate, axis.id, 'model', entries);
    if (!plan) continue;
    for (const step of plan.steps) {
      const previous = steps.get(step.protocol);
      if (!previous || step.repetitions > previous.repetitions) steps.set(step.protocol, step);
    }
  }
  if (missing.some((item) => item.id === 'stability')) {
    // Reuse short grading batteries (A/B/C or D/E) if they are missing.
    // For six-image semantic/graph protocols, keep the independent short
    // repeat selected by the stability planner instead of tripling six cases.
    let repeatedProtocol: RadarTestProtocol | undefined = (['reference', 'arrows'] as const).find((protocol) => steps.has(protocol));
    if (!repeatedProtocol) {
      const repeat = planMissingRadarAxis(candidate, 'stability', 'model', entries)?.steps[0];
      if (repeat) {
        const previous = steps.get(repeat.protocol);
        if (!previous || repeat.repetitions > previous.repetitions) steps.set(repeat.protocol, repeat);
        repeatedProtocol = repeat.protocol;
      }
    }
    if (repeatedProtocol) {
      const step = steps.get(repeatedProtocol)!;
      steps.set(repeatedProtocol, { ...step, repetitions: 3 });
    }
  }
  if (!steps.size) return null;
  return {
    axis: missing[0]!.id,
    profileId: candidate.profileId,
    profileName: candidate.name,
    steps: order.flatMap((protocol) => steps.has(protocol) ? [steps.get(protocol)!] : []),
  };
}

/** Read the radar from persisted campaigns, not from successful API calls.
 * A successful response may still lack usable decisions; those axes remain
 * explicitly unmeasured and must never be counted as a completed evaluation. */
export function radarEvaluationOutcome(entries: readonly DiagramLabArchiveEntry[], modelId: string, observationOnly = false) {
  const candidate = buildDiagramLabRadar(entries, 'model', [], observationOnly).find((item) => item.id === modelId);
  const missing = radarAxesFor({ observationOnly }).filter((axis) => candidate?.axes[axis.id].value === null || !candidate)
    .map((axis) => ({
      id: axis.id,
      label: axis.label,
      reason: diagnoseUnmeasuredRadarAxis(entries, modelId, axis.id, observationOnly),
    }));
  return { measured: candidate?.measured ?? 0, complete: candidate?.complete ?? false, missing };
}

export function resolveModelProfile(
  profiles: readonly RadarModelConfiguration[], grouping: RadarGrouping, candidate: RadarRankedCandidate,
  plan: Omit<RadarMissingTestRequest, 'id'> | null, selectedStrategy?: ScienceMethod,
) {
  if (!plan || grouping !== 'model') return plan;
  if (!profiles.length) return plan; // Compatibility with historical archives and older embeds.
  const needsGrading = plan.steps.some((step) => step.protocol !== 'graph');
  const needsGraph = plan.steps.some((step) => step.protocol === 'graph');
  const requestedMethod = plan.steps.find(step => step.protocol !== 'graph' && step.method !== 'compare')?.method;
  // Old exports retain this identifier, but new grading runs must never
  // silently execute the retired transcription-based route.
  if (requestedMethod === 'vision-then-analysis' || selectedStrategy === 'vision-then-analysis') return null;
  const graphModelFor = (profile: RadarModelConfiguration) => {
    const cfg = profile.configuration;
    const raw = cfg.visionModel.trim() || cfg.generativeModel?.trim() ||
      (cfg.correctionMethod === 'generative' ? cfg.analysisModel.trim() : '');
    // A native decision model does not own image-to-graph observations.
    return supportsLocalSystemOne(cfg) && isNativeDecisionModel(raw) ? '' : raw;
  };
  const canGrade = (profile: RadarModelConfiguration) => {
    const cfg = profile.configuration;
    const inspection = isInspectionStrategy(selectedStrategy) ? selectedStrategy : requestedMethod;
    if (isInspectionStrategy(inspection)) return cfg.analysisModel.trim() === candidate.id && supportsInspectionStrategy(inspection, cfg);
    if (selectedStrategy === decisionHybridDiagramMethod || requestedMethod === decisionHybridDiagramMethod)
      return cfg.analysisModel.trim() === candidate.id && canUseHybridVisualLogprobs({ ...cfg, endpoint: cfg.endpoint ?? '' }, true);
    if (isLogprobRadarMethod(selectedStrategy) || isLogprobRadarMethod(requestedMethod)) return cfg.analysisModel.trim() === candidate.id && canUseHybridVisualLogprobs({ ...cfg, endpoint: cfg.endpoint ?? '' }, selectedStrategy === 'direct-image-hybrid-zoom' || requestedMethod === 'direct-image-hybrid-zoom');
    if (!needsGrading) return true;
    // An explicitly selected direct-image benchmark must never silently become
    // Vision → analysis when a profile has two distinct models configured.
    if (selectedStrategy === 'image-direct-v1' || selectedStrategy === 'direct-image-batch') return cfg.correctionMethod === 'generative' &&
      cfg.analysisModel.trim() === candidate.id;
    if (cfg.analysisModel.trim() !== candidate.id) return false;
    if (requestedMethod === 'graph-first-v1' || requestedMethod === 'graph-first-v2' ||
        requestedMethod === 'direct-image-generative' || requestedMethod === 'direct-image-batch') return cfg.correctionMethod === 'generative';
    if (requestedMethod === 'direct-image-generative-thinking')
      return cfg.correctionMethod === 'generative' && cfg.apiCompatible === true && !cfg.omitReasoningParameter && isLoopbackPilotEndpoint(cfg.endpoint ?? '');
    if (requestedMethod === 'direct-image-systemone')
      return supportsLocalSystemOne(cfg) && (cfg.correctionMethod === 'decision' || cfg.correctionMethod === 'visual-decision') &&
        canTryVisualDecision(cfg);
    // Never fall back to text transcription for a scientific image.
    if (cfg.correctionMethod === 'generative') return true;
    return supportsLocalSystemOne(cfg) &&
      (cfg.correctionMethod === 'decision' || cfg.correctionMethod === 'visual-decision') &&
      canTryVisualDecision(cfg);
  };

  // Prefer a single profile able to measure every missing axis. A decision LLM
  // can grade a Vision transcription without itself being a graph-reading model:
  // in that case run the grading tests, never attribute the Vision LLM's graph
  // observations to the decision LLM.
  const matching = profiles.find((profile) => canGrade(profile) &&
    (!needsGraph || graphModelFor(profile) === candidate.id)) ??
    (needsGrading ? profiles.find((profile) => canGrade(profile)) : undefined);
  if (!matching) return null;
  const config = matching.configuration;
  const steps = plan.steps.filter((step) =>
    step.protocol !== 'graph' || graphModelFor(matching) === candidate.id);
  if (!steps.length) return null;
  // Every supported scientific grading route receives the original image.
  const method: DiagramMethodSelection = config.correctionMethod === 'generative'
    ? 'direct-image-generative' : 'direct-image-systemone';
  return {
    ...plan, profileId: matching.id, profileName: matching.name, modelId: candidate.id,
    steps: steps.map((step) => ({
      ...step, method: step.protocol === 'graph' || step.method !== 'compare' ? step.method : method,
    })),
  };
}
