import { expect, it } from 'vitest';
import { benchmarkError, campaignRound, inspectionBenefit } from '../src/evaluation/domain/sharedResponsesBenchmarkMetrics.ts';

it('évalue chaque inspection par la distance au barème', () => {
  expect(inspectionBenefit(0, .5, 1, false)).toBe('beneficial');
  expect(inspectionBenefit(.4, .6, .5, false)).toBe('neutral');
  expect(inspectionBenefit(.2, .7, .2, false)).toBe('degrading');
  expect(inspectionBenefit(null, .7, .2, false)).toBe('unmeasurable');
  expect(inspectionBenefit(.2, null, .2, true)).toBe('unresolved');
});

it('exporte des temps relatifs et des erreurs redigées, y compris un cache déclaré nul', () => {
  const privateText = 'Bearer key; https://personnel.example; élève; data:image/png;base64,abc';
  const round = campaignRound({
    role: 'continuation', kind: 'generation', startedAt: 250, elapsedMs: 25,
    originalImages: 0, crops: 1, requestBodyBytes: 500, cachedPromptTokens: 0, error: privateText,
  }, 100);
  expect(round).toMatchObject({ offsetMs: 150, elapsedMs: 25, cachedPromptTokens: 0,
    error: 'Échec de la requête ou de la validation' });
  expect(round).not.toHaveProperty('startedAt');
  expect(JSON.stringify(round)).not.toContain(privateText);
  expect(benchmarkError('HTTP 404')).toBe('HTTP 404');
});

it('compte séparément les décisions acceptées en écart et les replis par famille', async () => {
  const { summarizeDecisionFamilies } = await import('../src/evaluation/domain/sharedResponsesBenchmarkMetrics.ts');
  const accepted = { accepted: true, correct: false, fallback: false, letter: 'A' };
  const fallback = { accepted: false, correct: null, fallback: true, letter: 'D' };
  expect(summarizeDecisionFamilies([
    { criterionId: 'drawing', subcriterionId: 'drawing-proportions', decision: accepted },
    { criterionId: 'drawing', subcriterionId: 'drawing-page', decision: { ...accepted, correct: true } },
    { criterionId: 'legends', subcriterionId: 'legends-visible', decision: fallback },
  ])).toMatchObject({
    drawing: { accepted: 1, exact: 1, errors: 0 },
    proportions: { accepted: 1, exact: 0, errors: 1 },
    leaders: { accepted: 0, indeterminate: 1, fallbacks: 1 },
  });
});
