import { evaluationPromptReferences } from './evaluationPromptReferences.ts';
import { buildPilotReport, type PilotRun } from './pilotEvaluationProtocol.ts';
import { buildQuestionContractReport, type QuestionContractRun } from './questionContractPilot.ts';
import { buildQuestionContractRepeatabilityReport, type QuestionContractRepeatabilityRun, type RepeatabilityCount, type RepeatabilitySuite } from './questionContractRepeatability.ts';

export type BiologyCorrectionProtocol = 'contract' | 'standard' | 'pilot';
export type BiologyRadarAxis = 'grade' | 'rubric' | 'positives' | 'negatives' | 'traps' | 'critical';
export const BIOLOGY_RADAR_AXES: readonly { id: BiologyRadarAxis; label: string; detail: string; weight: number }[] = [
  { id: 'grade', label: 'Justesse de la note', detail: 'Fidélité à la note du professeur sur A/B/C. Une copie sans note exploitable pénalise la fiabilité du modèle, sans attribuer de zéro à l’étudiant.', weight: 30 },
  { id: 'rubric', label: 'Respect du barème', detail: 'Décisions identiques à celles du professeur pour les dix sous-critères de chaque copie A/B/C.', weight: 20 },
  { id: 'positives', label: 'Bonnes réponses reconnues', detail: 'Points attribués aux notions effectivement présentes dans les réponses A/B/C.', weight: 10 },
  { id: 'negatives', label: 'Erreurs détectées', detail: 'Points non attribués lorsque la réponse attendue est absente ou fausse dans A/B/C.', weight: 15 },
  { id: 'traps', label: 'Cas pièges', detail: 'Accord avec le barème sur les 3 dernières répétitions de D/E/F/G. Une décision non tranchée diminue la fiabilité, sans devenir un zéro de copie.', weight: 5 },
  { id: 'critical', label: 'Absence d’erreur majeure', detail: 'Pire écart absolu entre une note LLM complète et la note du professeur sur A/B/C/D/E/F/G : −20 points par point d’écart, 0/100 dès 5 points d’écart sur 10. Les notes indéterminées restent pénalisées dans la justesse.', weight: 20 },
];

export interface BiologyRadarObservation {
  timeline?: import('./radarTimeline.ts').TimelinePoint;
  radarProfile?: import('../../ai-engine/api/profile.ts').ExecutionProfile;
  campaignId?: string;
  revision?: string | null;
  prompts?: ReturnType<typeof evaluationPromptReferences>;
  durationMs?: number;
  repetition?: number;
  id: string;
  profileId: string;
  profile: string;
  model: string;
  provider: string;
  method: string;
  protocol: BiologyCorrectionProtocol;
  caseId: string;
  recordedAt: string;
  status: string;
  score: number | null;
  referenceScore: number;
  decisions: { id: string; expected: 0 | 1; awarded: number | null }[];
}

const STORAGE_KEY = 'companion:biology-teacher-radar:v1';
const BASELINE_IDS = ['A', 'B', 'C'] as const;
const STRESS_IDS = ['D', 'E', 'F', 'G'] as const;

function makeObservation(input: Omit<BiologyRadarObservation, 'id'>, identity: string): BiologyRadarObservation {
  return { ...input, revision: import.meta.env.VITE_EVALUATION_REVISION, id: [identity, input.profileId, input.model, input.provider, input.method, input.protocol, input.caseId, input.recordedAt].join('|') };
}
function decisionsFrom(benchmark: { subcriteria: readonly { id: string; expected: 0 | 1; awarded: number | null }[] } | null) {
  return benchmark?.subcriteria.map((item) => ({ id: item.id, expected: item.expected, awarded: item.awarded })) ?? [];
}

/** Persist summaries, never photos, prompts, student transcriptions or provider URLs. */
export function biologyRadarObservations(
  pilotRuns: readonly PilotRun[],
  contractRuns: readonly QuestionContractRun[],
  repeatabilityRuns: readonly QuestionContractRepeatabilityRun[],
  repetitions: RepeatabilityCount,
  suite: RepeatabilitySuite,
): BiologyRadarObservation[] {
  const pilot = buildPilotReport(pilotRuns, '');
  const contract = buildQuestionContractReport(contractRuns, '');
  const repeatability = buildQuestionContractRepeatabilityReport(repeatabilityRuns, '', repetitions, suite);
  const fromPilot = pilot.experiments.flatMap((experiment) => experiment.modelResults
    .filter((result) => experiment.stage !== 'vision' && result.benchmark !== null)
    .map((result) => makeObservation({
      profileId: result.profile, profile: result.profile, model: result.analysisModel,
      provider: result.provider, method: result.method, protocol: 'pilot',
      caseId: experiment.caseId, recordedAt: experiment.completedAt, status: result.status,
      score: result.score, referenceScore: experiment.modelResults.find((item) => item.profile === result.profile)?.referenceScore ?? 0,
      prompts: evaluationPromptReferences(result.traces), durationMs: result.durationMs.total,
      decisions: decisionsFrom(result.benchmark),
    }, 'pilot:' + experiment.stage)));
  const fromContract = contract.experiments.map((experiment) => makeObservation({
    radarProfile: experiment.radarProfile, profileId: experiment.profileId, profile: experiment.profile, model: experiment.analysisModel,
    provider: experiment.provider, method: experiment.method, protocol: experiment.variant,
    caseId: experiment.caseId, recordedAt: experiment.completedAt, status: experiment.status,
    score: experiment.score, referenceScore: experiment.referenceScore,
    prompts: evaluationPromptReferences(experiment.traces), durationMs: experiment.durationMs,
    decisions: decisionsFrom(experiment.benchmark),
  }, 'question-contract'));
  const fromRepeated = repeatability.experiments.map((experiment) => makeObservation({
    radarProfile: experiment.radarProfile, profileId: experiment.profileId, profile: experiment.profile, model: experiment.analysisModel,
    provider: experiment.provider, method: experiment.method, protocol: experiment.variant,
    caseId: experiment.caseId, recordedAt: experiment.completedAt, status: experiment.status,
    score: experiment.score, referenceScore: experiment.referenceScore,
    prompts: evaluationPromptReferences(experiment.traces), durationMs: experiment.durationMs,
    decisions: decisionsFrom(experiment.benchmark),
    repetition: experiment.repetition,
  }, 'repeatability:' + repeatability.suite + ':' + experiment.repetition));
  return [...fromPilot, ...fromContract, ...fromRepeated].filter((item) => item.model.trim().length > 0);
}

export function mergeBiologyRadarHistory(previous: readonly BiologyRadarObservation[], additions: readonly BiologyRadarObservation[]) {
  const entries = new Map(previous.map((item) => [item.id, item]));
  for (const item of additions) entries.set(item.id, item);
  return [...entries.values()].sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
}

export function loadBiologyRadarHistory(): BiologyRadarObservation[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is BiologyRadarObservation =>
      !!entry && typeof entry === 'object' && typeof entry.id === 'string' &&
      typeof entry.profileId === 'string' && typeof entry.model === 'string' &&
      typeof entry.caseId === 'string' && typeof entry.recordedAt === 'string' &&
      ['pilot', 'contract', 'standard'].includes(entry.protocol) &&
      Array.isArray(entry.decisions) && typeof entry.referenceScore === 'number' &&
      (entry.score === null || (typeof entry.score === 'number' && Number.isFinite(entry.score))));
  } catch { return []; }
}

export function saveBiologyRadarHistory(history: readonly BiologyRadarObservation[]): boolean {
  try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(history)); return true; }
  catch { return false; }
}

export interface BiologyRadarCandidate {
  id: string;
  name: string;
  provider: string;
  method: string;
  protocol: BiologyCorrectionProtocol;
  profileId?: string;
  axes: Record<BiologyRadarAxis, number | null>;
  measured: number;
  score: number | null;
  partialScore: number | null;
  gradeDifference: number | null;
  /** Worst absolute grade error on complete, teacher-keyed assessments. */
  maxGradeDifference: number | null;
  observations: BiologyRadarObservation[];
  /** Missing model decisions reduce benchmark reliability, never the student's grade. */
  unresolvedDecisions: number;
}

// A completed test with undecided subcriteria is still a measurement of model reliability.
// Such decisions do not become zero marks for a student; they simply cannot count as
// correct benchmark decisions. Actual transport/format failures remain unmeasured.
const valid = (item: BiologyRadarObservation) => item.status === 'success' &&
  item.decisions.length === 10 && new Set(item.decisions.map((d) => d.id)).size === 10 &&
  item.decisions.every((d) =>
    d && typeof d.id === 'string' && (d.expected === 0 || d.expected === 1) &&
    (d.awarded === null || (typeof d.awarded === 'number' &&
      Number.isFinite(d.awarded) && d.awarded >= 0 && d.awarded <= 1)));

const round = (n: number) => Math.round(n * 10) / 10;
const accuracy = (items: BiologyRadarObservation[]) => {
  const decisions = items.flatMap((item) => item.decisions);
  return round(100 * decisions.filter((d) => d.awarded !== null && Math.abs(d.awarded - d.expected) < 0.001).length / decisions.length);
};
const axisFraction = (items: BiologyRadarObservation[], expected: 0 | 1) => {
  const decisions = items.flatMap((item) => item.decisions).filter((d) => d.expected === expected);
  return decisions.length
    ? round(100 * decisions.filter((d) => d.awarded !== null && Math.abs(d.awarded - expected) < 0.001).length / decisions.length)
    : null;
};

/** Compare only like-for-like protocols and fully completed, teacher-keyed case sets. */
export function buildBiologyRadar(history: readonly BiologyRadarObservation[], protocol: BiologyCorrectionProtocol, grouping: 'model' | 'configuration' = 'model'): BiologyRadarCandidate[] {
  const groups = new Map<string, BiologyRadarObservation[]>();
  for (const item of history) {
    if (item.protocol !== protocol || !item.model.trim()) continue;
    const key = [item.provider, item.method, item.model, ...(grouping === 'configuration' ? [item.profileId] : [])].join('::');
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  const result = [...groups.entries()].map(([id, group]) => {
    const newest = [...group].sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
    const latestByCase = new Map<string, BiologyRadarObservation>();
    for (const entry of newest) {
      if (!latestByCase.has(entry.caseId) && valid(entry)) latestByCase.set(entry.caseId, entry);
    }
    const baseline = BASELINE_IDS.map((caseId) => latestByCase.get(caseId)).filter((item): item is BiologyRadarObservation => !!item);
    // The stress protocol runs each case three times. Count all three most recent
    // attempts per case, rather than cherry-picking the best (or last) response.
    const trapGroups = STRESS_IDS.map((caseId) =>
      newest.filter((entry) => entry.caseId === caseId && valid(entry)).slice(0, 3));
    const traps = trapGroups.flat();
    const ready = baseline.length === BASELINE_IDS.length;
    const grades = ready && baseline.every((item) =>
      item.score !== null && item.score >= 0 && item.score <= 10 &&
      item.decisions.every((decision) => decision.awarded !== null));
    const gradeDifference = grades
      ? round(baseline.reduce((sum, item) => sum + Math.abs(item.score! - item.referenceScore), 0) / baseline.length)
      : null;
    // If the model cannot produce a complete grade, its grade-quality axis is
    // penalized. Do not pass a fabricated 0/10 back into the student evaluation.
    const gradeQuality = ready ? round(100 * baseline.reduce((sum, item) =>
      sum + (item.score !== null && item.score >= 0 && item.score <= 10 &&
        item.decisions.every((decision) => decision.awarded !== null)
        ? Math.max(0, 1 - Math.abs(item.score - item.referenceScore) / 10) : 0), 0) / baseline.length) : null;
    // The mean grade accuracy hides catastrophic errors (e.g. 8/10 given to a
    // 0/10 copy). A dedicated worst-case axis makes these mistakes visible.
    // Only complete grades can demonstrate an error; unresolved grades are
    // already penalized by the grade axis and do not become student zeros.
    const graded = [...baseline, ...traps].filter((item) =>
      item.score !== null && item.score >= 0 && item.score <= 10 &&
      item.decisions.every((decision) => decision.awarded !== null));
    const maxGradeDifference = graded.length
      ? round(Math.max(...graded.map((item) => Math.abs(item.score! - item.referenceScore))))
      : null;
    const axes: Record<BiologyRadarAxis, number | null> = {
      grade: gradeQuality,
      rubric: ready ? accuracy(baseline) : null,
      positives: ready ? axisFraction(baseline, 1) : null,
      negatives: ready ? axisFraction(baseline, 0) : null,
      traps: trapGroups.every((runs) => runs.length > 0) ? accuracy(traps) : null,
      critical: ready ? maxGradeDifference === null ? 0 : round(Math.max(0, 100 - 20 * maxGradeDifference)) : null,
    };
    const available = BIOLOGY_RADAR_AXES.filter((axis) => axes[axis.id] !== null);
    const weighted = available.reduce((sum, axis) => sum + axes[axis.id]! * axis.weight, 0);
    const weightSum = available.reduce((sum, axis) => sum + axis.weight, 0);
    const complete = available.length === BIOLOGY_RADAR_AXES.length;
    return {
      id, name: newest[0]!.model, profileId: newest[0]!.profileId, provider: newest[0]!.provider, method: newest[0]!.method,
      protocol, axes, measured: available.length, score: complete ? round(weighted / weightSum) : null,
      partialScore: weightSum ? round(weighted / weightSum) : null,
      gradeDifference, maxGradeDifference,
      observations: [...latestByCase.values()],
      unresolvedDecisions: [...baseline, ...traps].reduce((sum, item) =>
        sum + item.decisions.filter((decision) => decision.awarded === null).length, 0),
    };
  });
  return result.sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.name.localeCompare(b.name));
}
