import type { CriterionWorkerLevel } from '../../shared/domain/criterionConcurrency.ts';

export const comparisonStrategies = [
  { id: 'A', label: 'Générative', hybrid: false, zoom: false },
  { id: 'B', label: 'Générative avec zoom', hybrid: false, zoom: true },
  { id: 'C', label: 'Hybride décisionnelle', hybrid: true, zoom: false },
  { id: 'D', label: 'Hybride décisionnelle avec zoom', hybrid: true, zoom: true },
] as const;

export type ComparisonStrategy = typeof comparisonStrategies[number];
export type CacheProtocol = 'unknown' | 'cold-confirmed' | 'warm';

export interface SharedComparisonJob {
  strategy: ComparisonStrategy;
  level: CriterionWorkerLevel;
  caseId: string;
  repetition: number;
}

export function sharedComparisonPlan(strategies: readonly ComparisonStrategy[], levels: readonly CriterionWorkerLevel[],
  cases: readonly string[], repetitions: number, offset = 0): SharedComparisonJob[] {
  const variants = strategies.flatMap(strategy => levels.map(level => ({ strategy, level })));
  return Array.from({ length: repetitions }, (_, index) => index + 1).flatMap(repetition =>
    cases.flatMap((caseId, index) => {
      const start = (repetition - 1 + index + offset) % variants.length;
      return [...variants.slice(start), ...variants.slice(0, start)].map(variant => ({ ...variant, caseId, repetition }));
    }));
}

interface ComparisonMeasurement extends SharedComparisonJob {
  durationMs: number;
  absoluteDeviation: number;
  exact: number;
  images: number;
}

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

export function compareSharedMeasurements(plan: readonly SharedComparisonJob[], measured: readonly ComparisonMeasurement[]) {
  const configurationId = (job: SharedComparisonJob) => job.strategy.id + ' ×' + job.level;
  const runs = new Map<string, ComparisonMeasurement[]>();
  for (const item of measured) {
    const key = configurationId(item);
    const row = runs.get(key) ?? [];
    row.push(item);
    runs.set(key, row);
  }
  const expected = new Map<string, Set<string>>();
  const observationId = (job: SharedComparisonJob) => job.caseId + ':' + job.repetition;
  for (const job of plan) {
    const key = configurationId(job);
    const cells = expected.get(key) ?? new Set();
    cells.add(observationId(job));
    expected.set(key, cells);
  }
  const rows = [...expected].flatMap(([configuration, cells]) => {
    const successful = runs.get(configuration) ?? [];
    if (!successful.length) return [];
    const durations = successful.map(item => item.durationMs).sort((a, b) => a - b);
    const n = durations.length;
    const comparable = n === cells.size && new Set(successful.map(observationId)).size === n &&
      successful.every(item => cells.has(observationId(item)));
    return [{
      configuration, comparable, planned: cells.size, count: n,
      averageMs: mean(durations), medianMs: (durations[Math.floor((n - 1) / 2)]! + durations[Math.floor(n / 2)]!) / 2,
      minMs: durations[0]!, maxMs: durations.at(-1)!,
      exact: mean(successful.map(item => item.exact)),
      deviation: mean(successful.map(item => item.absoluteDeviation)), images: mean(successful.map(item => item.images)),
    }];
  });
  const comparable = rows.filter(row => row.comparable);
  const minimum = (metric: 'averageMs' | 'images') => comparable.filter(row => row[metric] === Math.min(...comparable.map(other => other[metric])));
  return {
    rows,
    fastest: minimum('averageMs').map(row => row.configuration),
    mostAccurate: comparable.filter(row => !comparable.some(other => other.exact > row.exact ||
      (other.exact === row.exact && other.deviation < row.deviation))).map(row => row.configuration),
    fewestImages: minimum('images').map(row => row.configuration),
    tradeoffs: comparable.filter(row => !comparable.some(other => other.averageMs <= row.averageMs &&
      other.deviation <= row.deviation && other.exact >= row.exact &&
      (other.averageMs < row.averageMs || other.deviation < row.deviation || other.exact > row.exact))).map(row => row.configuration),
  };
}

export interface ComparisonLeaf {
  targetIndex: number;
  points: number | null;
  reference: number | null;
  decision?: { accepted: boolean; fallback: boolean };
}

export function compareHybridLeaves(runs: readonly { job: SharedComparisonJob; leaves: readonly ComparisonLeaf[] }[]) {
  const matchKey = ({ caseId, repetition, level, strategy }: SharedComparisonJob) =>
    [caseId, repetition, level, strategy.zoom].join(':');
  const baseline = new Map(runs.filter(run => !run.job.strategy.hybrid)
    .map(run => [matchKey(run.job), new Map(run.leaves.map(leaf => [leaf.targetIndex, leaf]))]));
  return runs.filter(run => run.job.strategy.hybrid).flatMap(({ job, leaves }) => {
    const comparable = baseline.get(matchKey(job));
    if (!comparable) return [];
    const outcomes = leaves.flatMap(leaf => {
      const control = comparable.get(leaf.targetIndex);
      if (!leaf.decision || !control || leaf.points === null || leaf.reference === null ||
        control.points === null || control.reference !== leaf.reference) return [];
      const hybridError = Math.abs(leaf.points - leaf.reference);
      const baselineError = Math.abs(control.points - leaf.reference);
      const difference = hybridError - baselineError;
      return [{ targetIndex: leaf.targetIndex, path: leaf.decision.accepted ? 'decision' : 'fallback',
        hybridError, baselineError, effect: Math.abs(difference) < .001 ? 'equal' : difference < 0 ? 'improved' : 'degraded' }];
    });
    return [{ job, outcomes }];
  });
}
