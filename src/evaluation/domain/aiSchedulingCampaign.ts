import type { AiCallScheduling } from '../../shared/domain/aiCallScheduling.ts';
import type { CriterionWorkerLevel } from '../../shared/domain/criterionConcurrency.ts';

export const aiSchedulingModes = ['continuous', 'synchronized-waves'] as const;
export const aiSchedulingLabels: Record<AiCallScheduling, string> = {
  continuous: 'Continu',
  'synchronized-waves': 'Vagues synchronisées',
};

export function aiSchedulingPlan(cases: readonly string[], levels: readonly CriterionWorkerLevel[],
  modes: readonly AiCallScheduling[], repetitions: number, offset = 0) {
  return Array.from({ length: repetitions }, (_, run) => cases.flatMap((caseId, caseIndex) =>
    levels.flatMap((level, levelIndex) => {
      const first = (run + caseIndex + levelIndex + offset) % Math.max(1, modes.length);
      return [...modes.slice(first), ...modes.slice(0, first)].map(mode => ({ mode, caseId, level, repetition: run + 1 }));
    }),
  )).flat();
}

interface SchedulingMeasurement {
  durationMs: number;
  exact: number;
  errors: string[];
  scheduling?: { absoluteDeviation: number | null; incomplete: boolean; cancelled: boolean };
}
type SchedulingJob = ReturnType<typeof aiSchedulingPlan>[number];

export function summarizeAiScheduling(plan: readonly SchedulingJob[],
  measurements: readonly (SchedulingJob & { sample: SchedulingMeasurement })[]) {
  const keyOf = (job: SchedulingJob) => job.mode + '/' + job.level;
  return [...new Set(plan.map(keyOf))].map(key => {
    const jobs = plan.filter(job => keyOf(job) === key);
    const rows = measurements.filter(job => keyOf(job) === key).map(job => job.sample);
    const valid = rows.filter(row => row.scheduling && !row.scheduling.incomplete && !row.scheduling.cancelled && !row.errors.length);
    const durations = valid.map(row => row.durationMs).sort((a, b) => a - b);
    const average = (values: number[]) => values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null;
    const middle = Math.floor(durations.length / 2);
    return {
      mode: jobs[0]!.mode, level: jobs[0]!.level, planned: jobs.length, measured: rows.length, valid: valid.length,
      minMs: durations[0] ?? null, maxMs: durations.at(-1) ?? null, meanMs: average(durations),
      medianMs: durations.length ? (durations[middle]! + durations[Math.floor((durations.length - 1) / 2)]!) / 2 : null,
      exact: average(valid.map(row => row.exact)),
      absoluteDeviation: average(valid.flatMap(row => row.scheduling?.absoluteDeviation ?? [])),
      incomplete: rows.filter(row => row.scheduling?.incomplete).length,
      failures: rows.filter(row => row.errors.length).length,
    };
  });
}
