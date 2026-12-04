import { expect, it } from 'vitest';
import { defaultAiModelConfiguration, type AiModelProfile } from '../../src/shared/domain/aiModelProfiles.ts';
import { planSavedDiagramEvaluation } from '../../src/evaluation/domain/savedDiagramEvaluation.ts';

const source: AiModelProfile = {
  id: 'qwen', name: 'Qwen hybride', mode: 'single', updatedAt: '2026-12-04',
  configuration: { ...defaultAiModelConfiguration, endpoint: 'http://localhost:1234/v1/responses', apiCompatible: true,
    analysisModel: 'qwen', hybridVisualChoice: true, criterionConcurrency: 8, smartZoom: false,
    analysisTemperature: .32, sharedResponsesLab: true, callScheduling: 'continuous' },
};

it('fige tous les réglages et ne substitue ni un batch ×4 ni un zoom activé', () => {
  const profile = structuredClone(source);
  const plan = planSavedDiagramEvaluation(profile);
  expect(plan.issue).toBeUndefined();
  expect(plan.applied).toEqual({ ...source.configuration, sharedResponsesCorrection: true, diagramGranularity: 'subcriterion' });
  profile.configuration.analysisTemperature = .8;
  expect(plan.applied.analysisTemperature).toBe(.32);
});

it.each([
  [{ endpoint: 'http://localhost:1234/api/v1/chat' }, /contexte mère/],
  [{ endpoint: 'http://localhost:1234/api/v1/chat', sharedResponsesLab: false }, /sonde hybride/],
  [{ diagramGranularity: 'criterion' }, /sous-critère/],
  [{ multimodalPrefixMode: 'sequential' }, /parallélisme/],
  [{ hybridVisualChoice: false, hybridVisualLogprobs: true }, /sans LogProbs/],
  [{ criterionByCriterion: false }, /correction par critère/],
] as const)('explique la configuration incompatible sans la remplacer : %j', (patch, message) => {
  expect(planSavedDiagramEvaluation({ ...source, configuration: { ...source.configuration, ...patch } }).issue).toMatch(message);
});
