import { expect, it } from 'vitest';
import { buildDiagramBenchmarkRows, planControlledDiagramBenchmark } from '../../../src/evaluation/domain/radarControlledBenchmark.ts';
import { buildScientificDiagramFixtureReport } from '../../../src/evaluation/domain/scientificDiagramFixtures.ts';
import { summarizeDiagramLabReport } from '../../../src/evaluation/domain/diagramLabHistory.ts';
import { RADAR_PRESETS } from '../../../src/evaluation/domain/diagramLabRadar.ts';

it('uses the same profile and the same three A/B/C repetitions in both arms', () => {
  const plans = planControlledDiagramBenchmark({ id: 'profile', name: 'Local', model: 'vision' }, RADAR_PRESETS.balanced, 'trial');
  expect(plans.map(plan => plan.trial?.comparisonId)).toEqual(['trial', 'trial']);
  expect(plans.map(plan => plan.steps.map(({ protocol, repetitions, method }) => [protocol, repetitions, method])))
    .toEqual([[['reference', 3, 'direct-image-batch']], [['reference', 3, 'direct-image-decision-hybrid-zoom']]]);
  expect(plans.every(plan => plan.profileId === 'profile' && plan.modelId === 'vision')).toBe(true);
});

it('keeps failures, abstentions and per-copy bias visible without imputed scores or times', () => {
  const report = buildScientificDiagramFixtureReport([], 3, '2026-11-30T06:00:00Z');
  const sample = (status: 'success' | 'failed', score: number | null, clientDurationMs: number, choice: string) =>
    ({ profileId: 'p', profileName: 'Local', model: 'vision', method: 'direct-image-batch', status,
      scoreStatus: score === null ? 'teacher-review-required' : 'scored', score, clientDurationMs,
      observations: [{ key: 'target', choice, teacherReviewRequested: choice === 'uncertain' }] });
  const cases = [{
    ...report.cases[2]!, caseId: 'C' as const, referenceScore: 1, gold: { target: 'partial' as const },
    experiments: [sample('success', 3, 1200, 'partial'), sample('success', null, 5000, 'uncertain'),
      sample('failed', null, 100, 'uncertain')] as typeof report.cases[number]['experiments'],
  }];
  const entry = summarizeDiagramLabReport({ ...report, cases }, 'finished');
  const [batch] = buildDiagramBenchmarkRows([entry]);
  expect(batch).toMatchObject({ attempts: 3, completeGrades: 1, failed: 1, medianMs: 1200, p95Ms: 1200,
    meanBias: 2, meanAbsoluteError: 2, expectedPartial: 2, correctPartial: 1, teacherReviewRuns: 1,
    cases: [{ caseId: 'C', meanBias: 2 }], settings: null });
  const historicalCases = cases.map(({ gold: _gold, ...testCase }) => testCase);
  const historical = summarizeDiagramLabReport({ ...report,
    cases: historicalCases as typeof report.cases,
  }, 'finished');
  expect(buildDiagramBenchmarkRows([historical])[0]).toMatchObject({ attempts: 3, expectedPartial: 0, meanBias: 2 });
});

it('isolates the effect of deterministic facts and of their targeted review', () => {
  const plans = planControlledDiagramBenchmark({ id: 'p', name: 'Local', model: 'vision' }, RADAR_PRESETS.balanced, 'trial', true);
  expect(plans.map(plan => plan.trial?.diagramFacts)).toEqual([undefined, 'first-pass', 'targeted-review']);
  expect(plans.every(plan => plan.steps.length === 1 && plan.steps[0]?.method === 'direct-image-batch')).toBe(true);
  expect(new Set(plans.map(plan => plan.trial?.id)).size).toBe(3);
});
