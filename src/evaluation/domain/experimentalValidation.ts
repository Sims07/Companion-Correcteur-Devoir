import { getRubricSubcriteria, type GradingProposal, type Rubric } from '../../correction/api/index.ts';
import type { ExecutionProfile } from '../../ai-engine/api/profile.ts';

export const validationCategories = {
  biology: 'Devoir classique de biologie',
  diagram: 'Schéma scientifique',
  mixed: 'Devoir mixte',
} as const;
export type ValidationCategory = keyof typeof validationCategories;

export const validationThresholds = {
  copies: 2, repetitions: 2, meanError: 0.05, worstError: 0.10,
  exactness: 0.90, completeness: 1, interventionRate: 0.10, errorRate: 0, instability: 0.05,
} as const;

export interface ValidationTarget { criterionId: string; subcriterionId?: string; max: number; label: string }
export function validationTargets(rubric: Rubric): ValidationTarget[] {
  return rubric.criteria.flatMap(criterion => {
    const leaves = getRubricSubcriteria(criterion);
    return leaves.length ? leaves.map(leaf => ({
      criterionId: criterion.id, subcriterionId: leaf.id, max: leaf.maxPoints, label: criterion.title + ' / ' + leaf.title,
    })) : [{ criterionId: criterion.id, max: criterion.maxPoints, label: criterion.title }];
  });
}

export interface TrialMeasurement {
  copy: string;
  repetition: number;
  elapsedMs: number;
  error: boolean;
  intervention: boolean;
  scores: Array<number | null>;
}

export function measureProposal(targets: ValidationTarget[], proposal?: GradingProposal) {
  return targets.map(target => {
    const criterion = proposal?.criteria.find(item => item.criterionId === target.criterionId);
    const unit = target.subcriterionId
      ? criterion?.subcriteria?.find(item => item.subcriterionId === target.subcriterionId)
      : criterion;
    return unit && unit.assessmentStatus !== 'not-evaluated' ? unit.points : null;
  });
}

export function assessCampaign(targets: ValidationTarget[], references: Record<string, number[]>, trials: TrialMeasurement[]) {
  const cases = Object.entries(references);
  const deviations: number[] = [];
  let exact = 0;
  let completed = 0;
  let worstError = 0;
  let instability = 0;
  const scale = targets.reduce((sum, target) => sum + Math.abs(target.max), 0);
  let repetitions = Infinity;
  for (const [copy, reference] of cases) {
    const runs = trials.filter(trial => trial.copy === copy);
    repetitions = Math.min(repetitions, new Set(runs.map(run => run.repetition)).size);
    for (const run of runs) {
      let absolute = 0;
      run.scores.forEach((value, index) => {
        if (value === null) return;
        const deviation = Math.abs(value - reference[index]);
        absolute += deviation;
        completed += 1;
        if (deviation < 0.00001) exact += 1;
      });
      const normalized = absolute / scale;
      deviations.push(normalized);
      worstError = Math.max(worstError, normalized);
    }
    const spread = reference.reduce((sum, _, index) => {
      const values = runs.flatMap(run => run.scores[index] === null ? [] : [run.scores[index]]);
      return sum + (values.length ? Math.max(...values) - Math.min(...values) : 0);
    }, 0);
    instability = Math.max(instability, spread / scale);
  }
  const units = targets.length * trials.length;
  const metrics = {
    copies: cases.length, repetitions: Number.isFinite(repetitions) ? repetitions : 0,
    meanError: deviations.reduce((sum, value) => sum + value, 0) / (deviations.length || 1),
    worstError, exactness: exact / (units || 1), completeness: completed / (units || 1),
    errorRate: trials.filter(trial => trial.error).length / (trials.length || 1),
    interventionRate: trials.filter(trial => trial.intervention).length / (trials.length || 1),
    instability, meanDurationMs: trials.reduce((sum, trial) => sum + trial.elapsedMs, 0) / (trials.length || 1),
  };
  const t = validationThresholds;
  const passes = scale > 0 && metrics.copies >= t.copies && metrics.repetitions >= t.repetitions
    && metrics.meanError <= t.meanError && metrics.worstError <= t.worstError && metrics.exactness >= t.exactness
    && metrics.completeness >= t.completeness && metrics.interventionRate <= t.interventionRate
    && metrics.errorRate === t.errorRate && metrics.instability <= t.instability;
  return { metrics, passes };
}

export const profileStates = {
  draft: 'Brouillon', experimental: 'Expérimental', candidate: 'Candidat', validated: 'Validé',
  published: 'Publié', revoked: 'Révoqué',
} as const;
export type ProfileState = keyof typeof profileStates;

export interface ExperimentalRevision {
  id: string;
  series: string;
  version: number;
  name: string;
  state: ProfileState;
  category: ValidationCategory;
  profile: ExecutionProfile;
  campaignId: string;
  evidenceEligible: boolean;
  metrics: ReturnType<typeof assessCampaign>['metrics'];
  thresholds: typeof validationThresholds;
  compatibility: { transport: string; runtime: string };
  limitations: string;
  events: Array<{ state: ProfileState; at: string }>;
}

const nextState: Partial<Record<ProfileState, ProfileState>> = {
  draft: 'experimental', experimental: 'candidate', candidate: 'validated', validated: 'published', published: 'revoked',
};

export function advanceRevision(revision: ExperimentalRevision, next: ProfileState, at = new Date().toISOString()): ExperimentalRevision {
  if (nextState[revision.state] !== next) throw new Error('Transition de profil invalide.');
  if (['candidate', 'validated', 'published'].includes(next) && !revision.evidenceEligible)
    throw new Error('Cette campagne ne remplit pas les conditions de validation.');
  return { ...revision, state: next, events: [...revision.events, { state: next, at }] };
}

export function rankCampaigns<T extends { assessment?: ReturnType<typeof assessCampaign> }>(campaigns: readonly T[]): T[] {
  return [...campaigns].sort((a, b) => {
    const left = a.assessment;
    const right = b.assessment;
    return Number(right?.passes ?? false) - Number(left?.passes ?? false)
      || (right?.metrics.completeness ?? 0) - (left?.metrics.completeness ?? 0)
      || (right?.metrics.exactness ?? 0) - (left?.metrics.exactness ?? 0)
      || (left?.metrics.meanError ?? Infinity) - (right?.metrics.meanError ?? Infinity)
      || (left?.metrics.meanDurationMs ?? Infinity) - (right?.metrics.meanDurationMs ?? Infinity);
  });
}
