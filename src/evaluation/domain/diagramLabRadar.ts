import type { AnalysisReasoningEffort } from '../../shared/domain/aiModelProfiles.ts';
import { SCIENTIFIC_DIAGRAM_FIXTURES, SCIENTIFIC_DIAGRAM_LABEL_POINTER_TARGET, fixturePointerIssueLabels, readFixturePointerPoints } from './scientificDiagramFixtures.ts';
import { DIAGRAM_SENSITIVITY_CASES, DIAGRAM_SENSITIVITY_TARGETS } from './scientificDiagramSensitivity.ts';
import { diagramLabProtocolLabels, type DiagramLabArchiveEntry, type DiagramLabProtocol } from './diagramLabHistory.ts';

export const RADAR_AXES = [
  { id: 'graphics', label: 'Qualité graphique', short: 'Graphisme', detail: 'Accord avec A/B/C et, lorsqu’elle est exécutée, la batterie de dessins entièrement synthétiques R1/R2/R3 (référence provisoire).' },
  { id: 'arrows', label: 'Correspondance des légendes', short: 'Légendes', detail: 'Fidélité aux points du barème sur les traits de rappel D/E, sans pointe de flèche requise. Accord catégoriel exact séparé (seul indicateur pour les anciennes lectures sans note).' },
  { id: 'precision', label: 'Précision de lecture', short: 'Précision', detail: 'Décisions visuelles exactes sur les campagnes complètes A/B/C, D/E et R1/R2/R3. Chaque attendu compte une fois par passage : ce score mesure la justesse, pas seulement les réponses renseignées.' },
  { id: 'biology', label: 'Cohérence biologique', short: 'Biologie', detail: 'Mutations S1/S2/S3 détectées après observation correcte du témoin S0.' },
  { id: 'relations', label: 'Lecture des relations', short: 'Relations', detail: 'Extraction indépendante : mutations reconnues et relations correctes préservées.' },
  { id: 'robustness', label: 'Robustesse aux pièges', short: 'Robustesse', detail: 'Absence de faux rejets sur les relations valides et de faux positifs sur les témoins.' },
  { id: 'stability', label: 'Stabilité', short: 'Stabilité', detail: 'Décisions identiques et déterminées sur au moins trois passages du même dessin.' },
  { id: 'coverage', label: 'Couverture', short: 'Couverture', detail: 'Part des décisions déterminées parmi les attendus mesurables des batteries complètes.' },
  { id: 'speed', label: 'Performance', short: 'Vitesse', detail: 'Durée totale moyenne par dessin : temps natif du moteur si disponible, sinon temps chronométré par l’application (réseau, éventuelles reprises et traitement inclus). 60 s correspondent à 50/100. Les temps applicatifs peuvent inclure la veille et ne sont pas directement comparables aux temps natifs.' },
] as const;

export type RadarAxisId = typeof RADAR_AXES[number]['id'];
/** Drawing-of-observation scope: directed process arrows are not a grading
 * requirement. Legacy axes remain readable in historical reports. */
export const OBSERVATION_RADAR_AXES: readonly { id: RadarAxisId; label: string; short: string; detail: string }[] =
  RADAR_AXES.filter(axis => axis.id !== 'relations' && axis.id !== 'robustness').map(axis =>
    axis.id === 'biology' ? { ...axis, detail: 'Exactitude des attendus de compréhension biologique sur A/B/C et R1/R2/R3.' } : axis);
export const observationRadarProtocol = (protocol: DiagramLabProtocol) =>
  protocol === 'reference' || protocol === 'arrows' || protocol === 'classroom';
export function radarAxesFor(candidate: { observationOnly?: boolean }) {
  return candidate.observationOnly ? OBSERVATION_RADAR_AXES : RADAR_AXES;
}
export type RadarWeights = Record<RadarAxisId, number>;
export type RadarGrouping = 'model' | 'profile' | 'method';

/** A saved configuration is used only to list models before their first test.
 * Evaluation results are still built exclusively from archived measurements. */
export interface RadarModelConfiguration {
  id: string;
  name: string;
  configuration: { endpoint?: string; visionModel: string; analysisModel: string; generativeModel?: string; correctionMethod?: string; apiCompatible?: boolean; analysisThinking?: boolean; analysisReasoningEffort?: AnalysisReasoningEffort; omitReasoningParameter?: boolean; analysisTemperature?: number; analysisTopP?: number; analysisTopK?: number };
}

export const RADAR_PRESETS = {
  scientific: { graphics: 1, arrows: 3, precision: 2, biology: 3, relations: 3, robustness: 3, stability: 2, coverage: 1, speed: 1 },
  balanced: { graphics: 1, arrows: 1, precision: 1, biology: 1, relations: 1, robustness: 1, stability: 1, coverage: 1, speed: 1 },
  throughput: { graphics: 1, arrows: 2, precision: 1, biology: 2, relations: 2, robustness: 2, stability: 1, coverage: 2, speed: 3 },
} as const satisfies Record<string, RadarWeights>;

export interface RadarEvidence {
  reportId: string;
  protocol: DiagramLabProtocol;
  createdAt: string;
  detail: string;
  observed: number;
  total: number;
}
export interface RadarAxisScore {
  value: number | null;
  reason: string;
  evidence: RadarEvidence[];
}
export interface RadarCandidate {
  observationOnly?: boolean;
  id: string;
  profileId: string;
  name: string;
  methods: string[];
  models: string[];
  axes: Record<RadarAxisId, RadarAxisScore>;
  measured: number;
  complete: boolean;
  updatedAt: string;
}
export interface RadarRankedCandidate extends RadarCandidate {
  weightedScore: number | null;
}

/** One row corresponds to a single drawing, repetition, profile and algorithm. */
interface Reading {
  profileId: string;
  profileName: string;
  model: string;
  method: string;
  variant: string;
  caseId: string;
  repetition: number;
  status: string;
  durationMs: number;
  providerDurationMs?: number | null;
  clientDurationMs?: number | null;
  observations: Record<string, string>;
  /** Keep numeric grades independent from categorical/native decisions. */
  pointObservations?: Record<string, { awardedPoints?: number | null; maxPoints?: number | null; decisionSource?: string; teacherReviewRequested?: boolean }>;
}
interface Battery {
  entry: DiagramLabArchiveEntry;
  readings: Reading[];
}
interface CandidateDraft {
  id: string;
  profileId: string;
  name: string;
  methods: Set<string>;
  models: Set<string>;
  updatedAt: string;
  batteries: Map<DiagramLabProtocol, Battery>;
  stabilityBatteries: Map<DiagramLabProtocol, Battery>;
  /** Most recent graph with measurable mutations, independently from latest completeness. */
  relationsBattery?: Battery;
}
interface Fraction {
  n: number;
  d: number;
  label: string;
}
const scienceKeys = Object.values(DIAGRAM_SENSITIVITY_TARGETS);

function limited(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value * 10) / 10));
}
function percent(n: number, d: number): number | null {
  return d > 0 && Number.isFinite(n) && Number.isFinite(d) ? limited(100 * n / d) : null;
}
function empty(reason: string): RadarAxisScore {
  return { value: null, reason, evidence: [] };
}
function evidence(battery: Battery, label: string, n: number, d: number): RadarEvidence {
  return { reportId: battery.entry.id, protocol: battery.entry.protocol, createdAt: battery.entry.createdAt,
    detail: label, observed: n, total: d };
}
function fromFraction(battery: Battery | null, label: string, fraction: Fraction | null, reason: string): RadarAxisScore {
  if (!battery || !fraction || !fraction.d) return empty(reason);
  return { value: percent(fraction.n, fraction.d), reason: label,
    evidence: [evidence(battery, label, fraction.n, fraction.d)] };
}

export function diagramCampaignModels(entry: DiagramLabArchiveEntry): string[] {
  const runs = entry.report.format === 'companion-scientific-diagram-protocol'
    ? entry.report.experiments : flatten(entry);
  return [...new Set(runs.map(run => run.model?.trim()).filter(Boolean))];
}

function flatten(entry: DiagramLabArchiveEntry): Reading[] {
  const report = entry.report;
  if (report.format === 'companion-scientific-diagram-protocol') return [];
  if (report.format === 'companion-scientific-diagram-blind-graph-report') {
    return report.cases.flatMap((testCase) => testCase.experiments.map((run) => ({
      profileId: run.profileId, profileName: run.profileName, model: run.model,
      method: run.zoom ? 'blind-graph-zoom' : 'blind-graph',
      variant: report.promptVariant, caseId: testCase.caseId, repetition: run.repetition,
      status: run.status, durationMs: run.durationMs,
      providerDurationMs: 'providerDurationMs' in run && typeof run.providerDurationMs === 'number' ? run.providerDurationMs : null,
      clientDurationMs: 'clientDurationMs' in run && typeof run.clientDurationMs === 'number' ? run.clientDurationMs : null,
      observations: run.observations && typeof run.observations === 'object' && !Array.isArray(run.observations)
        ? { ...run.observations } : {},
    })));
  }
  if (report.format === 'companion-scientific-diagram-sensitivity-report') {
    return report.cases.flatMap((testCase) => testCase.experiments.map((run) => ({
      profileId: run.profileId, profileName: run.profileName, model: run.model,
      method: run.method, variant: testCase.promptMode, caseId: testCase.caseId,
      repetition: run.repetition, status: run.status, durationMs: run.durationMs,
      providerDurationMs: 'providerDurationMs' in run && typeof run.providerDurationMs === 'number' ? run.providerDurationMs : null,
      clientDurationMs: 'clientDurationMs' in run && typeof run.clientDurationMs === 'number' ? run.clientDurationMs : null,
      observations: Object.fromEntries((Array.isArray(run.observations) ? run.observations : [])
        .map((item) => [item.key, item.choice])),
    })));
  }
  return report.cases.flatMap((testCase) => testCase.experiments.map((run) => ({
    profileId: run.profileId, profileName: run.profileName, model: run.model,
    method: run.method, variant: 'standard', caseId: testCase.caseId,
    repetition: run.repetition, status: run.status, durationMs: run.durationMs,
      providerDurationMs: 'providerDurationMs' in run && typeof run.providerDurationMs === 'number' ? run.providerDurationMs : null,
      clientDurationMs: 'clientDurationMs' in run && typeof run.clientDurationMs === 'number' ? run.clientDurationMs : null,
    observations: Object.fromEntries((Array.isArray(run.observations) ? run.observations : [])
        .map((item) => [item.key, item.choice])),
    pointObservations: Object.fromEntries((Array.isArray(run.observations) ? run.observations : [])
      .map((item) => [item.key, { awardedPoints: item.awardedPoints, maxPoints: item.maxPoints,
        decisionSource: item.decisionSource, teacherReviewRequested: item.teacherReviewRequested }])),
  })));
}

const requiredCases: Record<Exclude<DiagramLabProtocol, 'personal'>, readonly string[]> = {
  reference: ['A', 'B', 'C'], arrows: ['D', 'E'], classroom: ['R1', 'R2', 'R3'],
  semantic: ['S0', 'S1', 'S2', 'S3', 'S4', 'S5'],
  graph: ['S0', 'S1', 'S2', 'S3', 'S4', 'S5'],
};

/** Only complete, successfully executed and internally consistent series count.
 * A partial newer report never overwrites the last valid complete reference.
 * For profile grouping, complete strategies may coexist; for method grouping,
 * strategies are kept separate. */
function completeReadings(readings: Reading[], protocol: Exclude<DiagramLabProtocol, 'personal'>, repetitions: number): Reading[] {
  const variants = new Map<string, Reading[]>();
  for (const row of readings) {
    const key = row.method + '\u0000' + row.variant;
    const rows = variants.get(key) ?? [];
    rows.push(row);
    variants.set(key, rows);
  }
  return [...variants.values()].filter((rows) =>
    requiredCases[protocol].every((id) => {
      const caseRows = rows.filter((row) => row.caseId === id);
      return caseRows.length === repetitions && caseRows.every((row) =>
        row.status === 'success' && Number.isInteger(row.repetition) && row.repetition >= 1 &&
        row.repetition <= repetitions) && new Set(caseRows.map((row) => row.repetition)).size === repetitions;
    })).flatMap((rows) => rows);
}

function goldAccuracy(battery: Battery, key?: string | ((target: string) => boolean)): Fraction | null {
  let correct = 0;
  let labelled = 0;
  let resolved = 0;
  for (const run of battery.readings) {
    const matchingCase = battery.entry.report.format === 'companion-scientific-diagram-fixture-report'
      ? battery.entry.report.cases.find((c) => c.caseId === run.caseId) : null;
    if (!matchingCase) continue;
    // The reference photographs and 19 rubric targets did not change: a corrected
    // ground truth must apply to stored visual decisions too. Never rewrite the
    // archived report itself, and never regrade a report with a different rubric.
    const currentReference = battery.entry.protocol === 'reference'
      ? SCIENTIFIC_DIAGRAM_FIXTURES.find((item) => item.id === run.caseId) : undefined;
    const sameTargets = currentReference
      && Object.keys(currentReference.gold).length === Object.keys(matchingCase.gold).length
      && Object.keys(currentReference.gold).every((target) =>
        Object.prototype.hasOwnProperty.call(matchingCase.gold, target));
    const referenceGold = sameTargets ? currentReference.gold : matchingCase.gold;
    for (const [target, gold] of Object.entries(referenceGold)) {
      if (key && (typeof key === 'function' ? !key(target) : target !== key)) continue;
      if (gold !== 'present' && gold !== 'absent' && gold !== 'partial') continue;
      labelled++;
      const choice = run.observations[target];
      if (choice && choice !== 'uncertain') resolved++;
      if (choice === gold) correct++;
    }
  }
  // No model decision is not a claim of 0% accuracy.
  return labelled && resolved ? { n: correct, d: labelled, label: 'Décisions exactes / attendus étiquetés' } : null;
}

/** The D/E axis measures fidelity to the archived barème, not the number of
 * individually recognized leader lines. Never derive numeric credit from a
 * native categorical verdict. A missing target grade is not an incorrect grade. */
function labelPointerScore(battery: Battery | null): RadarAxisScore {
  const missing = 'Paire D/E non complète ou sans décision sur les traits de rappel.';
  if (!battery || battery.entry.report.format !== 'companion-scientific-diagram-fixture-report') return empty(missing);
  const report = battery.entry.report;
  const key = SCIENTIFIC_DIAGRAM_LABEL_POINTER_TARGET;
  const rows = battery.readings.filter(run => run.caseId === 'D' || run.caseId === 'E');
  const exact = goldAccuracy(battery, key);
  const determinate = (run: Reading) => ['present', 'partial', 'absent'].includes(run.observations[key] ?? '');
  const reviewCount = rows.filter(run => run.pointObservations?.[key]?.teacherReviewRequested === true).length;
  const reviewNotice = reviewCount ? ' Vérification humaine demandée : ' + reviewCount + '/' + rows.length
    + ' passages (propositions mesurées, non validées par un professeur).' : '';
  const numeric = rows.some(run => {
    const observation = run.pointObservations?.[key];
    return observation?.awardedPoints != null || observation?.decisionSource === 'scored-proposal'
      || observation?.decisionSource === 'visual-choice';
  });
  if (!numeric) {
    // Historical/decision-only campaigns do not contain numerical grades.
    // Preserve their original metric, explicitly labelled and never fabricated.
    if (!rows.length || !rows.every(determinate)) return empty(missing);
    const score = fromFraction(battery, 'Correspondance D/E : accord catégoriel exact (points non disponibles)', exact, missing);
    return { ...score, reason: score.reason + reviewNotice };
  }
  let error = 0, maximum = 0;
  const differences = new Map<string, { D?: number; E?: number }>();
  const referenceMax = report.cases.find(item => item.caseId === 'D')?.expectedPoints?.[key];
  const referenceZero = report.cases.find(item => item.caseId === 'E')?.expectedPoints?.[key];
  if (typeof referenceMax !== 'number' || !Number.isFinite(referenceMax) || referenceMax <= 0 || referenceZero !== 0)
    return empty('Référence numérique D/E absente ou invalide : fidélité au barème non mesurable.');
  const issues = new Set<string>();
  let usableCount = 0;
  for (const run of rows) {
    const { points, issue } = readFixturePointerPoints(run.pointObservations?.[key], run.observations[key], referenceMax);
    if (issue) {
      issues.add('Dessin ' + run.caseId + ', passage ' + run.repetition + ' : ' + fixturePointerIssueLabels[issue]);
      continue;
    }
    usableCount++;
    error += Math.abs(points - (run.caseId === 'D' ? referenceMax : referenceZero));
    maximum += referenceMax;
    const pairKey = JSON.stringify([run.profileId, run.model, run.method, run.variant, run.repetition]);
    const pair = differences.get(pairKey) ?? {};
    if (run.caseId === 'D') pair.D = points;
    else pair.E = points;
    differences.set(pairKey, pair);
  }
  if (issues.size) {
    const firstIssues = [...issues].slice(0, 3);
    return {
      value: null,
      reason: 'Fidélité D/E non mesurable. ' + firstIssues.join(' ; ') + '.'
        + (issues.size > firstIssues.length ? ' Autres passages concernés : voir le détail de la campagne.' : ''),
      evidence: [evidence(battery, 'Passages avec une note utilisable pour les traits de rappel', usableCount, rows.length)],
    };
  }
  if (!maximum || [...differences.values()].some(pair => pair.D === undefined || pair.E === undefined)) return empty(missing);
  const meanDifference = [...differences.values()].reduce((sum, pair) => sum + pair.D! - pair.E!, 0) / differences.size;
  const displayNumber = (n: number) => Number(n.toFixed(4)).toLocaleString('fr-FR');
  const label = 'Fidélité au barème D/E : 1 − erreur absolue / maximum.';
  const reason = label + ' Écart moyen des points D−E : ' + displayNumber(meanDifference) + ' / ' + displayNumber(referenceMax) + ' pt.'
    + (exact ? ' Accord catégoriel exact : ' + exact.n + '/' + exact.d + '.' : '') + reviewNotice;
  return { value: percent(maximum - error, maximum), reason, evidence: [
    evidence(battery, 'Points de fidélité au barème (maximum − erreur absolue)', Number((maximum - error).toFixed(8)), Number(maximum.toFixed(8))),
    ...(exact ? [evidence(battery, 'Accord catégoriel exact (indicateur complémentaire)', exact.n, exact.d)] : []),
  ] };
}

/** Recompute, rather than averaging existing percentages across dissimilar sizes.
 * The S0 baseline is required before a mutant may be classified. */
function sensitivityFractions(rows: Reading[]): {
  mutation: Fraction; correct: Fraction; controls: Fraction; rejection: Fraction; coverage: Fraction;
} {
  let hits = 0, comparable = 0, accepted = 0, valid = 0, falsePositive = 0, controlCount = 0;
  let falseRejection = 0, resolved = 0, expected = 0;
  const indexes = new Map<string, Reading>();
  for (const run of rows) indexes.set(run.method + ':' + run.variant + ':' + run.caseId + ':' + run.repetition, run);
  for (const run of rows) {
    const ref = DIAGRAM_SENSITIVITY_CASES.find((item) => item.id === run.caseId);
    if (!ref) continue;
    for (const [key, truth] of Object.entries(ref.gold)) {
      if (!scienceKeys.includes(key)) continue;
      expected++;
      const choice = run.observations[key];
      if (choice && choice !== 'uncertain') resolved++;
      if (truth === 'present') {
        valid++;
        if (choice === 'present') accepted++;
        if (choice === 'absent' || choice === 'partial') falseRejection++;
        if (run.caseId === 'S0' || run.caseId === 'S4') {
          controlCount++;
          if (choice === 'absent' || choice === 'partial') falsePositive++;
        }
      }
    }
    const target = ref.changedTarget;
    if (target && ['S1', 'S2', 'S3'].includes(run.caseId)) {
      const control = indexes.get(run.method + ':' + run.variant + ':S0:' + run.repetition);
      const base = control?.observations[target], observed = run.observations[target];
      if (base === 'present' && observed && observed !== 'uncertain') {
        comparable++;
        if (observed === 'absent') hits++;
      }
    }
  }
  return {
    mutation: { n: hits, d: comparable, label: 'Mutations correctement détectées / paires observables' },
    correct: { n: accepted, d: valid, label: 'Relations valides préservées / relations attendues correctes' },
    controls: { n: controlCount - falsePositive, d: controlCount, label: 'Relations témoins sans faux positif' },
    rejection: { n: valid - falseRejection, d: valid, label: 'Relations valides sans faux rejet' },
    coverage: { n: resolved, d: expected, label: 'Réponses déterminées / relations de référence' },
  };
}

function stabilityFraction(battery: Battery): Fraction | null {
  let stable = 0, examined = 0;
  const reps = battery.entry.plannedRepetitions;
  if (reps < 3) return null;
    const groups = new Map<string, Reading[]>();
    for (const run of battery.readings) {
      const key = run.method + '\u0000' + run.variant + '\u0000' + run.caseId;
      const group = groups.get(key) ?? [];
      group.push(run);
      groups.set(key, group);
    }
    for (const group of groups.values()) {
      if (group.length !== reps) continue;
      const gold = battery.entry.report.format === 'companion-scientific-diagram-fixture-report'
        ? battery.entry.report.cases.find((item) => item.caseId === group[0]?.caseId)?.gold
        : DIAGRAM_SENSITIVITY_CASES.find((item) => item.id === group[0]?.caseId)?.gold;
      for (const key of Object.keys(gold ?? {})) {
        examined++;
        const choices = group.map((run) => run.observations[key]);
        if (choices.every((choice) => !!choice && choice !== 'uncertain' && choice === choices[0])) stable++;
      }
    }
  return examined ? { n: stable, d: examined, label: 'Relations répétées à l’identique et déterminées' } : null;
}

function makeCandidateAxes(batteries: Map<DiagramLabProtocol, Battery>, stabilityBatteries: Map<DiagramLabProtocol, Battery>, relationsBattery?: Battery): Record<RadarAxisId, RadarAxisScore> {
  const reference = batteries.get('reference') ?? null;
  const classroom = batteries.get('classroom') ?? null;
  const arrows = batteries.get('arrows') ?? null;
  const semantic = batteries.get('semantic') ?? null;
  const graph = batteries.get('graph') ?? null;
  const valid = [reference, classroom, arrows, semantic, graph].filter((value): value is Battery => value !== null);
  const sem = semantic ? sensitivityFractions(semantic.readings) : null;
  const gr = graph ? sensitivityFractions(graph.readings) : null;
  const measurableGraph = relationsBattery ?? graph;
  const relationFractions = measurableGraph ? sensitivityFractions(measurableGraph.readings) : null;
  // Recompute from underlying counts; never average cohorts with different sizes.
  const graphicEvidence = [reference, classroom].filter((battery): battery is Battery => battery !== null)
    .map((battery) => ({ battery, fraction: goldAccuracy(battery) }))
    .filter((value): value is { battery: Battery; fraction: Fraction } => value.fraction !== null);
  const graphicsCount = graphicEvidence.reduce((sum, item) => sum + item.fraction.n, 0);
  const graphicsTotal = graphicEvidence.reduce((sum, item) => sum + item.fraction.d, 0);
  const graphics: RadarAxisScore = graphicsTotal > 0
    ? { value: percent(graphicsCount, graphicsTotal),
        reason: classroom ? 'Accord A/B/C et R1/R2/R3 (référence synthétique provisoire).'
          : 'Accord avec A/B/C',
        evidence: graphicEvidence.map(({ battery, fraction }) =>
          evidence(battery, fraction.label, fraction.n, fraction.d)) }
    : empty('A/B/C ou R1/R2/R3 non exécutés ou sans décision exploitable.');
  const arrowScore = labelPointerScore(arrows);
  // Aggregate labelled decisions, not per-drawing or per-campaign percentages.
  // A complete D/E campaign alone can populate this axis from old archives;
  // A/B/C contributes its 19 targets per drawing when a complete series exists.
  const precisionBatteries = [reference, arrows, classroom].filter((battery): battery is Battery => battery !== null)
    .map((battery) => ({ battery, fraction: goldAccuracy(battery) }))
    .filter((item): item is { battery: Battery; fraction: Fraction } => item.fraction !== null);
  const precisionCorrect = precisionBatteries.reduce((sum, item) => sum + item.fraction.n, 0);
  const precisionTotal = precisionBatteries.reduce((sum, item) => sum + item.fraction.d, 0);
  const precision: RadarAxisScore = precisionTotal
    ? { value: percent(precisionCorrect, precisionTotal),
        reason: 'Décisions exactes / attendus visuels sur A/B/C et D/E, pondérés par le nombre de critères examinés.',
        evidence: precisionBatteries.map(({ battery, fraction }) => evidence(battery,
          battery.entry.protocol === 'reference' ? 'Précision de lecture A/B/C' : 'Précision de lecture D/E',
          fraction.n, fraction.d)) }
    : empty('Aucune décision exploitable sur une batterie complète A/B/C ou D/E.');
  const biology = fromFraction(semantic, 'Détection des mutations S1/S2/S3', sem?.mutation ?? null, 'S0–S5 incomplets ou aucune paire témoin/erreur observable.');
  const graphValue = relationFractions && relationFractions.mutation.d > 0 && relationFractions.correct.d > 0
    ? limited((100 * relationFractions.mutation.n / relationFractions.mutation.d + 100 * relationFractions.correct.n / relationFractions.correct.d) / 2)
    : null;
  const relations: RadarAxisScore = measurableGraph && relationFractions && graphValue !== null
    ? { value: graphValue, reason: '50 % détection des mutations + 50 % conservation des relations correctes.',
        evidence: [evidence(measurableGraph, relationFractions.mutation.label, relationFractions.mutation.n, relationFractions.mutation.d),
          evidence(measurableGraph, relationFractions.correct.label, relationFractions.correct.n, relationFractions.correct.d)] }
    : empty('Extraction de graphe S0–S5 manquante ou non mesurable.');
  const robustness = sem && gr && semantic && graph &&
    sem.rejection.d > 0 && sem.controls.d > 0 && gr.rejection.d > 0 && gr.controls.d > 0
    ? {
        value: limited(100 * (sem.rejection.n + sem.controls.n + gr.rejection.n + gr.controls.n) /
          (sem.rejection.d + sem.controls.d + gr.rejection.d + gr.controls.d)),
        reason: 'Relations correctes non rejetées et témoins sans faux positifs (lecture sémantique et graphe).',
        evidence: [
          evidence(semantic, sem.rejection.label, sem.rejection.n, sem.rejection.d),
          evidence(semantic, sem.controls.label, sem.controls.n, sem.controls.d),
          evidence(graph, gr.rejection.label, gr.rejection.n, gr.rejection.d),
          evidence(graph, gr.controls.label, gr.controls.n, gr.controls.d),
        ],
      } : empty('Deux batteries complètes (biologie et graphe) sont nécessaires.');
  // A later one-pass reference must not erase an earlier valid 3-pass stability
  // experiment. Accuracy uses the newest complete series; stability uses the
  // newest complete repeated series, independently for each protocol.
  const repeats = [...stabilityBatteries.values()].flatMap((battery) => {
    const result = stabilityFraction(battery);
    return result ? [{ battery, result }] : [];
  });
  const stable = repeats.reduce((sum, item) => sum + item.result.n, 0);
  const examined = repeats.reduce((sum, item) => sum + item.result.d, 0);
  const stability: RadarAxisScore = examined > 0
    ? { value: percent(stable, examined), reason: 'Décisions déterminées identiques sur au moins trois passages.',
        evidence: repeats.map(({ battery, result }) =>
          evidence(battery, result.label, result.n, result.d)) }
    : empty('Au moins 3 passages d’une même batterie sont nécessaires.');
  let covered = 0, possible = 0;
  const coverageEvidence: RadarEvidence[] = [];
  for (const battery of valid) {
    if (battery.entry.protocol === 'semantic' || battery.entry.protocol === 'graph') {
      const fraction = sensitivityFractions(battery.readings).coverage;
      covered += fraction.n; possible += fraction.d;
      coverageEvidence.push(evidence(battery, fraction.label, fraction.n, fraction.d));
    } else {
      let localCovered = 0, localPossible = 0;
      for (const run of battery.readings) {
        const ref = battery.entry.report.format === 'companion-scientific-diagram-fixture-report'
          ? battery.entry.report.cases.find((item) => item.caseId === run.caseId) : null;
        for (const key of Object.keys(ref?.gold ?? {})) {
          possible++; localPossible++;
          if (run.observations[key] && run.observations[key] !== 'uncertain') {
            covered++; localCovered++;
          }
        }
      }
      coverageEvidence.push(evidence(battery, 'Décisions déterminées / attendus', localCovered, localPossible));
    }
  }
  const coverage: RadarAxisScore = possible > 0
    ? { value: percent(covered, possible), reason: 'Part des décisions déterminées dans les batteries complètes.',
        evidence: coverageEvidence }
    : empty('Aucune batterie complète avec attendus mesurables.');
  const timed = (ms: number | null | undefined): ms is number =>
    typeof ms === 'number' && Number.isFinite(ms) && ms >= 0;
  // Native server timing is preferred, but the monotonic, explicitly tagged
  // client timer allows any compatible provider to receive a real score.
  // Legacy durationMs is NOT used: it may include hours of laptop sleep.
  const duration = (run: Reading): { ms: number; origin: 'native' | 'client' } | null =>
    timed(run.providerDurationMs) ? { ms: run.providerDurationMs, origin: 'native' }
      : timed(run.clientDurationMs) ? { ms: run.clientDurationMs, origin: 'client' }
        : null;
  const readings = valid.flatMap(battery => battery.readings);
  const measuredTimes = readings.map(duration).filter((item): item is NonNullable<typeof item> => item !== null);
  const missingProtocols = valid.filter(battery => battery.readings.some(run => duration(run) === null))
    .map(battery => diagramLabProtocolLabels[battery.entry.protocol]);
  const nativeCount = measuredTimes.filter(item => item.origin === 'native').length;
  const clientCount = measuredTimes.length - nativeCount;
  const avgMs = measuredTimes.length
    ? measuredTimes.reduce((sum, item) => sum + item.ms, 0) / measuredTimes.length : null;
  const originNote = clientCount === 0 ? 'Durées natives du moteur.'
    : nativeCount === 0 ? 'Durées chronométrées par l’application : elles incluent le réseau et peuvent être affectées par la veille du navigateur.'
      : 'Mesure mixte (durées natives et chronométrées par l’application) : comparaison entre moteurs indicative.';
  const speed: RadarAxisScore = avgMs !== null && measuredTimes.length === readings.length
    ? { value: limited(100 / (1 + avgMs / 60_000)),
        reason: '100 ÷ (1 + ' + (clientCount === 0 ? 'durée native moyenne' : 'durée moyenne') + ' par dessin / 60 s). ' + originNote +
          ' Toutes les relectures d’un dessin sont incluses.',
        evidence: valid.map(battery => {
          const times = battery.readings.map(duration);
          const allNative = times.every(t => t?.origin === 'native');
          const allClient = times.every(t => t?.origin === 'client');
          return evidence(battery, allNative ? 'Durée native du moteur (ms)' :
            allClient ? 'Durée observée par l’application (ms)' :
              'Durée mixte native / application (ms)',
          times.reduce<number>((sum, t) => sum + (t?.ms ?? 0), 0), times.length);
        }) }
    : empty('Durées fiables : ' + measuredTimes.length + '/' + readings.length +
        ' passages mesurés. Manquants : ' + (missingProtocols.join(' ; ') || 'aucune batterie complète') +
        '. Les anciennes archives sans temps natif ni durée applicative explicite nécessitent une relance ciblée ; les durées historiques du navigateur ne sont pas réutilisées.');
  return { graphics, arrows: arrowScore, precision, biology, relations, robustness, stability, coverage, speed };
}

export function buildDiagramLabRadar(
  entries: readonly DiagramLabArchiveEntry[],
  grouping: RadarGrouping = 'profile',
  savedProfiles: readonly RadarModelConfiguration[] = [],
  observationOnly = false,
): RadarCandidate[] {
  const candidates = new Map<string, CandidateDraft>();
  for (const entry of [...entries].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    if (entry.state !== 'finished' || entry.protocol === 'personal' || (observationOnly && !observationRadarProtocol(entry.protocol))) continue;
    // D/E artwork changed in fixture v7: the microscopy leaders no longer
    // have arrowheads. Keep older reports in history, but do not score v6
    // arrowheaded images as evidence for the new leader-line benchmark.
    if (entry.protocol === 'arrows' && entry.report.format === 'companion-scientific-diagram-fixture-report'
      && typeof entry.report.version === 'number' && entry.report.version < 7) continue;
    // v8 R1/R2/R3 used vector drawings with a different visual gold.
    // Keep those reports in history, but never mix their measurements with v9 raster images.
    if (entry.protocol === 'classroom' && entry.report.format === 'companion-scientific-diagram-fixture-report'
      && entry.report.version !== 9) continue;
    const rows = flatten(entry);
    const participant = new Map<string, Reading[]>();
    for (const row of rows) {
      // The same model can be used by several saved profiles in one campaign.
      // Keep their series separate when validating completeness, otherwise
      // duplicate repetitions would incorrectly invalidate a whole battery.
      const modelName = typeof row.model === 'string' ? row.model.trim() : '';
      if (grouping === 'model' && !modelName) continue;
      const key = grouping === 'model' ? modelName + '\u0000' + row.profileId
        : grouping === 'method' ? row.profileId + '\u0000' + row.method + '\u0000' + row.variant
          : row.profileId;
      const participantRows = participant.get(key) ?? [];
      participantRows.push(row);
      participant.set(key, participantRows);
    }
    for (const [participantKey, participantRows] of participant) {
      const full = completeReadings(participantRows, entry.protocol, entry.plannedRepetitions);
      const first = participantRows[0];
      if (!first) continue;
      const key = grouping === 'model' ? (typeof first.model === 'string' ? first.model.trim() : '') : participantKey;
      let candidate = candidates.get(key);
      if (!candidate) {
        candidate = { id: key, profileId: first.profileId,
          name: grouping === 'model' ? key : first.profileName,
          updatedAt: entry.createdAt, methods: new Set<string>(), models: new Set<string>(),
          batteries: new Map<DiagramLabProtocol, Battery>(),
          stabilityBatteries: new Map<DiagramLabProtocol, Battery>() };
        candidates.set(key, candidate);
      }
      for (const row of participantRows) {
        candidate.methods.add(row.method + (row.variant === 'standard' ? '' : ' · ' + row.variant));
        if (row.model) candidate.models.add(row.model);
      }
      if (full.length) {
        if (entry.protocol === 'graph' && !candidate.relationsBattery) {
          const first = full[0]!;
          const homogeneous = full.filter((run) => run.method === first.method && run.variant === first.variant);
          const fractions = sensitivityFractions(homogeneous);
          if (fractions.mutation.d > 0 && fractions.correct.d > 0) {
            candidate.relationsBattery = { entry, readings: homogeneous };
          }
        }
        if (!candidate.batteries.has(entry.protocol)) candidate.batteries.set(entry.protocol, { entry, readings: full });
        if (entry.plannedRepetitions >= 3 && !candidate.stabilityBatteries.has(entry.protocol)) {
          candidate.stabilityBatteries.set(entry.protocol, { entry, readings: full });
        }
      }
    }
  }
  if (grouping === 'model') {
    // Show configured models even when they have never run an experiment.
    // Empty candidates stay unscored; they never borrow a different model's evidence.
    for (const profile of savedProfiles) {
      for (const model of [profile.configuration.analysisModel, profile.configuration.visionModel]) {
        const id = model.trim();
        if (!id || candidates.has(id)) continue;
        candidates.set(id, {
          id, name: id, profileId: profile.id, updatedAt: profile.name,
          methods: new Set<string>(), models: new Set([id]),
          batteries: new Map<DiagramLabProtocol, Battery>(),
          stabilityBatteries: new Map<DiagramLabProtocol, Battery>(),
        });
      }
    }
  }
  return [...candidates.values()].map((candidate) => {
    const axes = makeCandidateAxes(candidate.batteries, candidate.stabilityBatteries, candidate.relationsBattery);
    if (observationOnly) {
      const biologyEvidence = ['reference', 'classroom'].flatMap(protocol => {
        const battery = candidate.batteries.get(protocol as DiagramLabProtocol);
        const fraction = battery && goldAccuracy(battery, target => target.startsWith('understanding::'));
        return battery && fraction ? [evidence(battery, 'Compréhension biologique : décisions exactes / attendus', fraction.n, fraction.d)] : [];
      });
      const total = biologyEvidence.reduce((sum, item) => sum + item.total, 0);
      axes.biology = total ? { value: percent(biologyEvidence.reduce((sum, item) => sum + item.observed, 0), total),
        reason: 'Compréhension biologique des dessins d’observation A/B/C et R1/R2/R3.', evidence: biologyEvidence }
        : empty('Aucune batterie A/B/C ou R1/R2/R3 complète avec décision biologique exploitable.');
      axes.relations = empty('Ancienne batterie S0–S5 hors périmètre des dessins d’observation.');
      axes.robustness = empty('Ancienne batterie S0–S5 hors périmètre des dessins d’observation.');
    }
    const activeAxes = radarAxesFor({ observationOnly });
    const measured = activeAxes.filter((axis) => axes[axis.id].value !== null).length;
    return {
      id: candidate.id, profileId: candidate.profileId,
      name: grouping === 'method' ? candidate.name + ' · ' + [...candidate.methods].join(', ') : candidate.name,
      methods: [...candidate.methods].sort(), models: [...candidate.models].sort(),
      axes, measured, complete: measured === activeAxes.length, ...(observationOnly ? { observationOnly: true } : {}),
      updatedAt: candidate.batteries.size ? candidate.updatedAt : '',
    };
  }).sort((a, b) => b.measured - a.measured || a.name.localeCompare(b.name, 'fr'));
}


/** A completed graph battery can be scientifically indeterminate without being an
 * unfinished test. Keep this distinction explicit and offer a different reading
 * strategy at most once, never the same six expensive calls on a loop. */
export interface GraphRadarDiagnostic {
  kind: 'not-run' | 'measured' | 'retry' | 'exhausted' | 'unusable';
  message: string;
  reportId?: string;
}

export function diagnoseGraphRadarMeasurement(
  entries: readonly DiagramLabArchiveEntry[], modelId: string,
): GraphRadarDiagnostic {
  const sorted = [...entries].filter((entry) =>
    entry.protocol === 'graph' && entry.state === 'finished' &&
    entry.report.format === 'companion-scientific-diagram-blind-graph-report')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  let latest: { entry: DiagramLabArchiveEntry; rows: Reading[] } | null = null;
  let measured: DiagramLabArchiveEntry | null = null;
  let completedSecondReading = false;
  for (const entry of sorted) {
    const modelRows = flatten(entry).filter((run) => run.model.trim() === modelId);
    for (const profileId of new Set(modelRows.map((run) => run.profileId))) {
      const complete = completeReadings(
        modelRows.filter((run) => run.profileId === profileId), 'graph', entry.plannedRepetitions);
      if (!complete.length) continue;
      if (complete.some((run) => run.method === 'blind-graph-zoom')) completedSecondReading = true;
      // Compare one homogeneous (method + prompt variant) series per archive.
      const first = complete[0]!;
      const rows = complete.filter((run) => run.method === first.method && run.variant === first.variant);
      if (!latest) latest = { entry, rows };
      const fractions = sensitivityFractions(rows);
      if (!measured && fractions.mutation.d > 0 && fractions.correct.d > 0) measured = entry;
    }
  }
  if (measured) return { kind: 'measured', message: 'Relations mesurables.', reportId: measured.id };
  if (!latest) return { kind: 'not-run', message: 'Aucune batterie de graphe complète enregistrée.' };

  const { entry, rows } = latest;
  const fractions = sensitivityFractions(rows);
  if (fractions.mutation.d > 0 && fractions.correct.d > 0) {
    return { kind: 'measured', message: 'Relations mesurables.', reportId: entry.id };
  }
  if (fractions.mutation.d !== 0 || fractions.correct.d === 0) {
    return { kind: 'unusable',
      message: 'Batterie terminée, mais preuves insuffisantes pour calculer la note Relations. Consultez la campagne plutôt que de répéter le même test.',
      reportId: entry.id };
  }

  const names: Record<string, string> = {
    [DIAGRAM_SENSITIVITY_TARGETS.transcription]: 'flèche ADN → ARN',
    [DIAGRAM_SENSITIVITY_TARGETS.translation]: 'flèche ARN → Protéine',
    [DIAGRAM_SENSITIVITY_TARGETS.nucleus]: 'noyau dans la cellule',
  };
  const blocked: string[] = [];
  const control = new Map(rows.filter((row) => row.caseId === 'S0')
    .map((row) => [row.repetition, row]));
  for (const row of rows.filter((run) => ['S1', 'S2', 'S3'].includes(run.caseId))) {
    const target = DIAGRAM_SENSITIVITY_CASES.find((item) => item.id === row.caseId)?.changedTarget;
    if (!target) continue;
    const baseline = control.get(row.repetition)?.observations[target];
    const observed = row.observations[target];
    const label = names[target] ?? target;
    const detail = baseline !== 'present' ? 'S0 : ' + label + ' non confirmée'
      : observed !== 'present' && observed !== 'absent' && observed !== 'partial'
        ? row.caseId + ' : ' + label + ' indécidable' : null;
    if (detail && !blocked.includes(detail)) blocked.push(detail);
  }
  const prefix = 'Six dessins traités, mais mesure indéterminée : 0/' + (rows.length / 6 * 3) +
    ' mutations comparables. ' + (blocked.length ? blocked.join(' ; ') + '. ' : '');
  return completedSecondReading
    ? { kind: 'exhausted', reportId: entry.id,
      message: prefix + 'La seconde lecture ciblée a déjà été effectuée sans lever ce blocage. Aucune relance identique proposée ; choisissez un autre modèle ou consultez la campagne.' }
    : { kind: 'retry', reportId: entry.id,
      message: prefix + 'Une seconde lecture ciblée des flèches (zoom si disponible) peut être tentée une seule fois.' };
}

/** Explain a missing measure from locally archived runs, without inventing
 * a zero or treating a successful network request as a scored decision. */
export function diagnoseUnmeasuredRadarAxis(
  entries: readonly DiagramLabArchiveEntry[], modelId: string, axis: RadarAxisId, observationOnly = false,
): string {
  if (observationOnly) entries = entries.filter(entry => observationRadarProtocol(entry.protocol));
  const protocol: Exclude<DiagramLabProtocol, 'personal'> | null =
    axis === 'graphics' ? 'reference'
      : axis === 'arrows' ? 'arrows'
        : axis === 'biology' ? (observationOnly ? 'reference' : 'semantic')
          : axis === 'relations' ? 'graph' : null;
  const relevant = [...entries].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .filter((entry) => entry.protocol !== 'personal' && (protocol === null || entry.protocol === protocol)
      && (axis !== 'precision' || entry.protocol === 'reference' || entry.protocol === 'arrows' || entry.protocol === 'classroom')
      && (axis !== 'stability' || entry.plannedRepetitions >= 3))
    .map((entry) => ({
      entry, rows: flatten(entry).filter((row) => typeof row.model === 'string' && row.model.trim() === modelId),
    }))
    .find(({ rows }) => rows.length > 0);
  if (!relevant) {
    return axis === 'stability'
      ? 'Aucune série de trois passages enregistrée pour ce LLM.'
      : axis === 'precision' ? 'Aucune campagne complète A/B/C, D/E ou R1/R2/R3 exploitable pour ce LLM.'
      : protocol !== null
        ? 'Aucune campagne ' + diagramLabProtocolLabels[protocol] + ' enregistrée pour ce LLM.'
        : 'Aucune preuve suffisante pour cet axe dans les campagnes enregistrées.';
  }
  if (axis === 'relations') {
    const graphDiagnostic = diagnoseGraphRadarMeasurement(entries, modelId);
    if (graphDiagnostic.kind === 'retry' || graphDiagnostic.kind === 'exhausted' ||
      graphDiagnostic.kind === 'unusable') return graphDiagnostic.message;
  }
  const { entry, rows } = relevant;
  const currentProtocol = entry.protocol as Exclude<DiagramLabProtocol, 'personal'>;
  const expected = requiredCases[currentProtocol].length * entry.plannedRepetitions;
  const successes = rows.filter((run) => run.status === 'success').length;
  const complete = [...new Set(rows.map((row) => row.profileId))]
    .some((profileId) => completeReadings(rows.filter((row) => row.profileId === profileId),
      currentProtocol, entry.plannedRepetitions).length > 0);
  if (!complete) {
    return 'Dernière campagne : ' + successes + '/' + expected +
      ' passages réussis, série incomplète ou interrompue. Consultez la campagne.';
  }
  const resolved = rows.reduce((sum, run) => sum + Object.values(run.observations)
    .filter((choice) => choice === 'present' || choice === 'absent' || choice === 'partial').length, 0);
  if (resolved === 0) return 'Tous les passages ont abouti, mais aucune décision exploitable n’a été récupérée.';
  if (entry.state !== 'finished') return 'Une campagne existe, mais sa sauvegarde définitive n’est pas encore confirmée.';
  return 'Les passages existent, mais ils ne satisfont pas les conditions de mesure de cet axe.';
}

/** A provisional indicator is intentionally NOT a global rating or a rank.
 * It uses only measured axes, without treating missing tests as zeros. */
export function observedRadarScore(candidate: RadarCandidate, weights: RadarWeights): number | null {
  if (!validRadarWeights(weights)) return null;
  const observed = radarAxesFor(candidate).filter((axis) => weights[axis.id] > 0 && candidate.axes[axis.id].value !== null);
  const total = observed.reduce((sum, axis) => sum + weights[axis.id], 0);
  if (total === 0) return null;
  return limited(observed.reduce((sum, axis) =>
    sum + candidate.axes[axis.id].value! * weights[axis.id], 0) / total);
}

export function validRadarWeights(value: unknown): value is RadarWeights {
  return !!value && typeof value === 'object' && RADAR_AXES.every((axis) => {
    const weight = (value as Record<string, unknown>)[axis.id];
    return typeof weight === 'number' && Number.isInteger(weight) && weight >= 0 && weight <= 5;
  }) && RADAR_AXES.some((axis) => (value as RadarWeights)[axis.id] > 0);
}

export function rankDiagramLabRadar(candidates: readonly RadarCandidate[], weights: RadarWeights): RadarRankedCandidate[] {
  if (!validRadarWeights(weights)) return candidates.map((candidate) => ({ ...candidate, weightedScore: null }));
  return candidates.map((candidate) => {
    const axes = radarAxesFor(candidate);
    const totalWeight = axes.reduce((sum, axis) => sum + weights[axis.id], 0);
    return { ...candidate, weightedScore: candidate.complete && totalWeight > 0
      ? limited(axes.reduce((sum, axis) => sum + (candidate.axes[axis.id].value ?? 0) * weights[axis.id], 0) / totalWeight)
      : null };
  }).sort((a, b) => (b.weightedScore ?? -1) - (a.weightedScore ?? -1) ||
    b.measured - a.measured || a.name.localeCompare(b.name, 'fr'));
}


/** Method-only ranking: compare exactly the same measured axes across all
 * participating algorithms, never fill unavailable axes with zero. It is not
 * a nine-axis global leaderboard. */
export function compareRadarCommonAxes(candidates: readonly RadarCandidate[], weights: RadarWeights) {
  const commonAxes = radarAxesFor({ observationOnly: candidates.some(candidate => candidate.observationOnly) }).filter((axis) => candidates.length >= 2 &&
    candidates.every(candidate => Boolean(candidate.observationOnly) === Boolean(candidates[0]?.observationOnly)) &&
    candidates.every((candidate) => candidate.axes[axis.id].value !== null));
  const weighted = commonAxes.filter((axis) => weights[axis.id] > 0);
  const total = weighted.reduce((sum, axis) => sum + weights[axis.id], 0);
  const comparable = validRadarWeights(weights) && weighted.length >= 4 && total > 0;
  const rows = candidates.map((candidate) => ({
    id: candidate.id,
    score: comparable
      ? limited(weighted.reduce((sum, axis) => sum + candidate.axes[axis.id].value! * weights[axis.id], 0) / total)
      : null,
  })).sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  return { commonAxes: commonAxes.map((axis) => axis.id), weightedAxes: weighted.map((axis) => axis.id), rows };
}
