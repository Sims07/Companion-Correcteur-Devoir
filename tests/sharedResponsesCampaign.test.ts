import { expect, it } from 'vitest';
import { compareSharedMeasurements, comparisonStrategies, sharedComparisonPlan } from '../src/evaluation/domain/sharedResponsesCampaign.ts';

it('planifie uniquement les combinaisons choisies et alterne leur ordre', () => {
  const strategies = [comparisonStrategies[0], comparisonStrategies[3]] as const;
  const jobs = sharedComparisonPlan(strategies, [1, 8], ['A', 'C'], 2);
  expect(jobs).toHaveLength(16);
  expect(jobs.slice(0, 4).map(job => job.strategy.id + job.level)).toEqual(['A1', 'A8', 'D1', 'D8']);
  expect(jobs.slice(4, 8).map(job => job.strategy.id + job.level)).toEqual(['A8', 'D1', 'D8', 'A1']);
  expect(jobs[8]).toMatchObject({ caseId: 'A', repetition: 2, level: 8 });
});

it('exclut les séries incomplètes des recommandations et conserve les compromis mesurés', () => {
  const jobs = sharedComparisonPlan(comparisonStrategies, [8], ['A', 'C'], 1);
  const measurements = jobs.filter(job => !(job.strategy.id === 'B' && job.caseId === 'C')).map(job => {
    const hybridWithZoom = job.strategy.id === 'D';
    return { ...job, durationMs: (job.caseId === 'A' ? 100 : 200) + (job.strategy.id === 'C' ? 30 : hybridWithZoom ? 10 : 0),
      exact: hybridWithZoom ? 18 : 16, absoluteDeviation: hybridWithZoom ? 1 : 2, images: hybridWithZoom ? 2 : 1 };
  });
  const result = compareSharedMeasurements(jobs, measurements);
  expect(result.fastest).toEqual(['A ×8']);
  expect(result.mostAccurate).toEqual(['D ×8']);
  expect(result.tradeoffs).toEqual(['A ×8', 'D ×8']);
  expect(result.fewestImages).toEqual(['A ×8', 'C ×8']);
  expect(result.rows).toContainEqual(expect.objectContaining({
    configuration: 'A ×8', minMs: 100, maxMs: 200, averageMs: 150, medianMs: 150, count: 2,
  }));
  expect(result.rows).toContainEqual(expect.objectContaining({ configuration: 'B ×8', count: 1, comparable: false }));
});
