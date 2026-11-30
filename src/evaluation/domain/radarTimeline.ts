import { isLogprobRadarMethod } from './logprobRadar.ts';
import { diagramMethodLabels, type DiagramMethod, type DiagramMethodSelection } from './scientificDiagramProtocol.ts';
import { blindVisualObservationPrompt } from './scientificDiagramBlindGraph.ts';
import { diagramSensitivityContext } from './scientificDiagramSensitivity.ts';
import { BIOLOGY_RADAR_AXES, buildBiologyRadar, type BiologyRadarObservation } from './biologyTeacherRadar.ts';
import type { DiagramLabArchiveEntry } from './diagramLabHistory.ts';
import { buildDiagramLabRadar, observedRadarScore, radarAxesFor, observationRadarProtocol, type RadarWeights } from './diagramLabRadar.ts';
import type { RadarTestStep } from './diagramLabRadarLaunch.ts';

export const scienceMethods = {
  'image-direct-v1': { label: 'Image → LLM → correction directe · référence', graphVariant: 'baseline', promptMode: 'standard' },
  'parallel-no-zoom': { label: 'Par sous-critère · sans zoom', graphVariant: 'baseline', promptMode: 'standard' },
  'parallel-historical-zoom': { label: 'Par sous-critère · zoom historique', graphVariant: 'baseline', promptMode: 'standard' },
  'parallel-adaptive-zoom': { label: 'Par sous-critère · zoom adaptatif', graphVariant: 'baseline', promptMode: 'standard' },
  'direct-image-batch': { label: 'Batch ×4 — image à chaque requête', graphVariant: 'baseline', promptMode: 'standard' },
  'graph-first-v1': { label: 'Image → graphe → correction · v1', graphVariant: 'isolated-arrows-outside', promptMode: 'standard' },
  'leaders-v1': { label: 'Graphe · détecteur des longs traits (#438)', graphVariant: 'pixel-leaders-v1', promptMode: 'standard' },
  'pixel-v1': { label: 'Graphe · détecteur des petites pointes (#439)', graphVariant: 'pixel-arrows', promptMode: 'standard' },
  'direct-v1': { label: 'Lecture directe du graphe · v1', graphVariant: 'baseline', promptMode: 'standard' },
  'guided-v1': { label: 'Examen guidé, trait par trait · v1', graphVariant: 'isolated-arrows-outside', promptMode: 'guided' },
  'graph-first-v2': { label: 'Image → relations légendes/structures → correction · v2', graphVariant: 'baseline', promptMode: 'standard' },
  'vision-then-analysis': { label: 'Vision puis analyse — 2 étapes', graphVariant: 'baseline', promptMode: 'standard' },
  'direct-image-generative-thinking': { label: 'Image → modèle génératif — Think ON', graphVariant: 'baseline', promptMode: 'standard' },
  'direct-image-logprobs': { label: 'Image → logprobs seuls · expérimental', graphVariant: 'baseline', promptMode: 'standard' },
  'direct-image-hybrid': { label: 'Image → hybride logprobs + génératif · expérimental', graphVariant: 'baseline', promptMode: 'standard' },
  'direct-image-hybrid-zoom': { label: 'Image → hybride logprobs + génératif + zoom · expérimental', graphVariant: 'baseline', promptMode: 'standard' },
  'direct-image-decision-hybrid-zoom': { label: 'Image → hybride décisionnel + génératif + zoom', graphVariant: 'baseline', promptMode: 'standard' },
  'direct-image-systemone': { label: 'Image → décisionnel System One — sans OCR', graphVariant: 'baseline', promptMode: 'standard' },
} as const;
export type ScienceMethod = keyof typeof scienceMethods;
/** Executable scientific methods; the retired two-stage method remains in
 * scienceMethods for historical archives and previously exported trials. */
export const ACTIVE_SCIENCE_METHOD_IDS: readonly ScienceMethod[] =
  (Object.keys(scienceMethods) as ScienceMethod[]).filter(method => method !== 'vision-then-analysis');
/** Canonical observed-method label, shared by history, comparisons and exclusions. */
export function biologyRunMethodLabel(protocol: 'contract' | 'standard' | 'pilot', method: string, provider: string): string {
  const protocolLabel = ({ contract: 'Contrats par question', standard: 'Barème standard', pilot: 'Pilote' })[protocol];
  return protocolLabel + ' · ' + method + ' · ' + provider;
}
export interface RadarTrial {
  id: string;
  method: ScienceMethod;
  weights: RadarWeights;
  comparisonId?: string;
  diagramFacts?: 'first-pass' | 'targeted-review';
}
export interface TimelinePoint {
  id: string;
  date: string;
  model: string;
  label: string;
  revision?: string | null;
  prompts: string[];
  score: number | null;
  axes: Record<string, number | null>;
  scienceMethod?: ScienceMethod;
  biologyMethod?: 'contract' | 'standard';
  instructions?: string[];
  protocolLabel?: string;
  comparisonBasis?: string;
  caseCounts?: Record<string, number>;
  batteryEngines?: Array<{ protocol: string; engine: string }>;
  logprobRouting?: RadarRoutingSummary;
  reconstructed?: boolean;
}

/** Graph-only S0–S5 strategies stay in the archive, not in observation grading. */
export const OBSERVATION_SCIENCE_METHOD_IDS = ACTIVE_SCIENCE_METHOD_IDS.filter(method =>
  !['leaders-v1', 'pixel-v1', 'direct-v1', 'guided-v1'].includes(method));
export function trialSteps(method: ScienceMethod, observationOnly = false): RadarTestStep[] {
  const { promptMode, graphVariant } = scienceMethods[method];
  // Real correction engines remain distinct from the blind-graph observation battery.
  const gradingMethod: DiagramMethodSelection = method in diagramMethodLabels ? method as DiagramMethod : 'compare';
  return (['reference', 'arrows', 'semantic', 'graph'] as const).filter(protocol => !observationOnly || observationRadarProtocol(protocol)).map(protocol => ({
    protocol, repetitions: protocol === 'reference' ? 3 : 1, method: protocol === 'graph' ? 'compare'
      : method === 'image-direct-v1' ? 'direct-image-generative' : gradingMethod,
    promptMode, graphVariant, zoom: false,
  }));
}

/** Report-level provenance: never infer a scoring engine from the selected
 * graph strategy. Use actual recorded method IDs and graph variants instead. */
export function recordedRadarBatteryEngines(group: readonly DiagramLabArchiveEntry[], model: string) {
  return group.flatMap((entry) => {
    const report = entry.report;
    // Different report formats have different experiment shapes. Project only
    // the shared engine metadata instead of flattening incompatible unions.
    const runs: Array<{ model: string; method?: string }> =
      report.format === 'companion-scientific-diagram-protocol'
        ? report.experiments.map(({ model: id, method }) => ({ model: id, method }))
        : report.format === 'companion-scientific-diagram-fixture-report'
          ? report.cases.flatMap((testCase) => testCase.experiments.map(({ model: id, method }) => ({ model: id, method })))
          : report.format === 'companion-scientific-diagram-sensitivity-report'
            ? report.cases.flatMap((testCase) => testCase.experiments.map(({ model: id, method }) => ({ model: id, method })))
            : report.cases.flatMap((testCase) => testCase.experiments.map(({ model: id }) => ({ model: id })));
    if (!runs.some((run) => run.model === model)) return [];
    if (report.format === 'companion-scientific-diagram-blind-graph-report') {
      return [{ protocol: entry.title, engine: 'Extraction de graphe · ' + report.promptVariant }];
    }
    const engines = [...new Set(runs.flatMap((run) =>
      run.model === model && run.method
        ? [diagramMethodLabels[run.method as DiagramMethod] ?? run.method] : []))];
    return engines.length ? [{ protocol: entry.title, engine: engines.join(' / ') }] : [];
  });
}

export interface RadarRoutingSummary {
  runs: number;
  probes: number;
  fastCriteria: number;
  generativeCriteria: number | null;
  totalCriteria: number;
  reviewTargets: number | null;
}
/** Only summarize the completed evidence actually used by the radar.
 * Independent graph runs never count as hybrid grading. */
export function summarizeRadarRouting(group: readonly DiagramLabArchiveEntry[], model: string,
  evidenceIds: readonly string[]): RadarRoutingSummary | undefined {
  const ids = new Set(evidenceIds);
  let runs = 0, probes = 0, fastCriteria = 0, totalCriteria = 0, reviewTargets = 0;
  let hasHybrid = false;
  for (const entry of group) {
    const report = entry.report;
    if (!ids.has(entry.id) || report.format === 'companion-scientific-diagram-blind-graph-report' ||
      report.format === 'companion-scientific-diagram-protocol') continue;
    for (const testCase of report.cases) for (const run of testCase.experiments) {
      const routing = run.logprobRouting;
      if (run.model !== model || run.status !== 'success' || !routing || routing.unavailable ||
        !isLogprobRadarMethod(run.method) || (entry.trial && entry.trial.method !== run.method)) continue;
      runs++;
      probes += routing.probes;
      fastCriteria += routing.fastCriteria;
      totalCriteria += routing.totalCriteria;
      if (run.method !== 'direct-image-logprobs') {
        hasHybrid = true;
        reviewTargets += run.observations.filter(observation => observation.teacherReviewRequested).length;
      }
    }
  }
  return runs ? { runs, probes, fastCriteria, totalCriteria,
    generativeCriteria: hasHybrid ? totalCriteria - fastCriteria : null,
    reviewTargets: hasHybrid ? reviewTargets : null } : undefined;
}

export function sciencePoints(group: DiagramLabArchiveEntry[], weights: RadarWeights, observationOnly = false): TimelinePoint[] {
  if (observationOnly) group = group.filter(entry => observationRadarProtocol(entry.protocol));
  if (!group.length) return [];
  const latest = group.reduce((a, b) => a.createdAt > b.createdAt ? a : b);
  const trial = latest.trial;
  const prompts = [...new Set(group.flatMap(({report}) => [
    report.protocolId,
    ...('cases' in report ? report.cases.flatMap(c => c.experiments.flatMap(e =>
      'prompts' in e ? (e.prompts ?? []).map(p => p.promptId + ' v' + (p.promptVersion ?? '?')) : [])) : []),
    ...(report.format === 'companion-scientific-diagram-blind-graph-report' ? [report.promptVariant] : []),
    ...(report.format === 'companion-scientific-diagram-sensitivity-report' ? report.promptModes : []),
  ]))].filter(Boolean);
  const evidenceFor = (entry: DiagramLabArchiveEntry) => {
    if (!('cases' in entry.report)) return null;
    const cases = entry.report.cases.map(item => [item.caseId, Object.entries(item.gold ?? {}).sort()]).sort();
    return { protocol: entry.protocol, id: entry.report.protocolId, repetitions: entry.plannedRepetitions, cases };
  };
  const reports = new Map(group.map(entry => [entry.id, evidenceFor(entry)]));
  function measurementScope(candidate: ReturnType<typeof buildDiagramLabRadar>[number]) {
    const sources = radarAxesFor(candidate).map(axis => {
      const signatures = candidate.axes[axis.id].evidence.map(item => JSON.stringify(reports.get(item.reportId)));
      return [...new Set(signatures)].sort();
    });
    const references = [...new Set(sources.flat())].sort();
    const byAxis = sources.map(list => list.map(signature => references.indexOf(signature)));
    return JSON.stringify([references, byAxis, Object.entries(trial?.weights ?? weights).sort()]);
  }
  return buildDiagramLabRadar(group, 'model', [], observationOnly).map(candidate => ({
    id: trial?.id ?? latest.id, date: latest.createdAt, model: candidate.id,
    label: trial ? scienceMethods[trial.method]?.label ?? trial.method : candidate.methods.map(raw => {
      const [method, variant] = raw.split(' · ');
      return [diagramMethodLabels[method as DiagramMethod] ?? method, variant].filter(Boolean).join(' · ');
    }).join(' + ') || 'Méthode non renseignée',
    protocolLabel: [...new Set(group.map(entry => entry.title))].join(' / '),
    comparisonBasis: measurementScope(candidate),
    caseCounts: Object.fromEntries(radarAxesFor(candidate).map(axis => [axis.label, new Set(candidate.axes[axis.id].evidence
      .flatMap(item => reports.get(item.reportId)?.cases.map(([id]) => id) ?? [])).size])),
    scienceMethod: trial?.method ?? (candidate.methods.length === 1 && candidate.methods[0] === 'graph-first-v1' ? 'graph-first-v1' : undefined),
    instructions: trial && !observationOnly ? [diagramSensitivityContext(scienceMethods[trial.method].promptMode),
      blindVisualObservationPrompt(scienceMethods[trial.method].graphVariant)] : undefined,
    revision: latest.revision, prompts: [...candidate.methods, ...prompts],
    batteryEngines: recordedRadarBatteryEngines(group, candidate.id),
    logprobRouting: summarizeRadarRouting(group, candidate.id, candidate.axes.coverage.evidence.map(item => item.reportId)),
    score: observedRadarScore(candidate, trial?.weights ?? weights),
    axes: Object.fromEntries(radarAxesFor(candidate).map(axis => [axis.label, candidate.axes[axis.id].value])),
  }));
}

export function biologyPoints(group: BiologyRadarObservation[]): TimelinePoint[] {
  return (['contract', 'standard', 'pilot'] as const).flatMap(protocol =>
    buildBiologyRadar(group, protocol).map(candidate => {
      const rows = group.filter(row => row.protocol === protocol && row.method === candidate.method &&
        row.provider === candidate.provider && row.model === candidate.name);
      const latest = rows.reduce((a, b) => a.recordedAt > b.recordedAt ? a : b);
      return {
        id: [latest.campaignId ?? latest.id, protocol, candidate.id].join('|'),
        date: latest.recordedAt, model: candidate.name, revision: latest.revision,
        label: biologyRunMethodLabel(protocol, candidate.method, candidate.provider),
        protocolLabel: [...new Set(rows.map(r => r.caseId))].sort().join(' / '),
        comparisonBasis: JSON.stringify([candidate.provider, BIOLOGY_RADAR_AXES.map(axis => axis.weight),
          rows.map(row => JSON.stringify([row.caseId, row.referenceScore,
            row.decisions.map(item => [item.id, item.expected]).sort()])).sort()]),
        caseCounts: Object.fromEntries(BIOLOGY_RADAR_AXES.map(axis => [axis.label,
          new Set(rows.filter(row => (axis.id === 'traps' ? ['D','E','F','G'] : ['A','B','C']).includes(row.caseId)).map(row => row.caseId)).size])),
        biologyMethod: protocol === 'pilot' ? undefined : protocol,
        prompts: [...new Set(rows.flatMap(row => (row.prompts ?? []).map(p => p.promptId + ' v' + (p.promptVersion ?? '?'))))],
        score: candidate.score ?? candidate.partialScore,
        axes: Object.fromEntries(BIOLOGY_RADAR_AXES.map(axis => [axis.label, candidate.axes[axis.id]])),
      };
    }));
}

export function campaignGroups<T>(rows: readonly T[], key: (row: T) => string) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const id = key(row);
    const group = groups.get(id);
    if (group) group.push(row);
    else groups.set(id, [row]);
  }
  return [...groups.values()];
}
