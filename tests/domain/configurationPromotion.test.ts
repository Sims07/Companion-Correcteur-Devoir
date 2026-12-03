import { expect, it } from 'vitest';
import { defaultAiModelConfiguration, type AiModelProfile } from '../../src/shared/domain/aiModelProfiles.ts';
import { configurationPromotion } from '../../src/evaluation/domain/configurationPromotion.ts';
import { promotionIssue } from '../../src/evaluation/domain/radarPromotion.ts';
import { resolveSingleOperationalExecution, type OperationalConfiguration } from '../../src/correction/domain/operationalConfiguration.ts';

const source: AiModelProfile = {
  id: 'my-lab', name: 'Mon Qwen hybride', updatedAt: '2026-12-03', mode: 'single',
  configuration: { ...defaultAiModelConfiguration,
    endpoint: 'https://laboratoire.local/v1/responses', apiCompatible: true, apiKey: 'secret-du-labo',
    analysisModel: 'qwen/qwen3.8-27b@4bit', visionModel: 'lecteur', hybridVisualChoice: true,
    criterionConcurrency: 8, diagramGranularity: 'subcriterion', callScheduling: 'synchronized-waves',
    smartZoom: false, smartZoomBudget: 6, smartZoomCopyBudget: 14, smartZoomRejections: 3, inspectionConcurrency: 2,
    analysisThinking: false, omitReasoningParameter: true, analysisTemperature: .3, analysisTopP: .88, analysisTopK: 32,
    contextLength: 20_000, gradingOutputTokens: 1400, detailedJustifications: true,
  },
};
const operational: OperationalConfiguration = {
  primary: { provider: 'lmstudio', address: 'https://correction.local/v1/responses',
    token: 'secret-du-professeur', model: 'qwen/qwen3.8-27b@4bit' }, adopted: [],
};

it('keeps the saved hybrid, transport, sampling and parallelism without copying credentials or forcing Radar zoom', () => {
  const candidate = configurationPromotion(source, 'diagram');
  expect(promotionIssue(candidate)).toBeUndefined();
  expect(promotionIssue(configurationPromotion(source, 'standard'))).toMatch(/hybride/);
  const profile = candidate.profile!;
  expect(profile).toMatchObject({ strategy: 'hybrid-choice', validatedTransport: 'lmstudio-responses',
    concurrency: 8, granularity: 'subcriterion', scheduling: 'synchronized-waves',
    parameters: { smartZoom: false, zoomBudget: 6, smartZoomCopyBudget: 14, smartZoomRejections: 3,
      inspectionConcurrency: 2, temperature: .3, topP: .88, topK: 32, thinking: false, omitReasoningParameter: true,
      contextLength: 20_000, outputTokens: 1400, detailedJustifications: true } });
  expect(JSON.stringify(candidate)).not.toMatch(/laboratoire\.local|secret-du-labo|lecteur/);
  const run = resolveSingleOperationalExecution(operational, {}, 'diagram', { revision: 'direct', profile });
  expect(run.diagram).toMatchObject({ endpoint: 'https://correction.local/v1/responses', apiKey: 'secret-du-professeur',
    criterionConcurrency: 8, callScheduling: 'synchronized-waves', hybridVisualChoice: true, smartZoom: false,
    analysisTemperature: .3, gradingOutputTokens: 1400 });
});

it('carries the automatic mode and portable reading settings when they apply', () => {
  const auto = configurationPromotion({ ...source, configuration: { ...source.configuration, criterionConcurrency: 'auto' } }, 'diagram');
  expect(promotionIssue(auto)).toBeUndefined();
  expect(resolveSingleOperationalExecution(operational, {}, 'diagram', { revision: 'auto', profile: auto.profile! })
    .diagram.criterionConcurrency).toBe('auto');
  const standard = configurationPromotion({ ...source, configuration: { ...source.configuration,
    hybridVisualChoice: false, transcriptionTokenLimit: 700, transcriptionPromptMode: 'ocr',
    transcriptionRepeatPenalty: 1.15, transcriptionPenaltyParameter: 'repeat_penalty', transcriptionFrequencyPenalty: .3,
  } }, 'standard');
  expect(promotionIssue(standard)).toBeUndefined();
  expect(resolveSingleOperationalExecution({ ...operational, transcription: 'lecteur' }, {}, 'standard',
    { revision: 'lecture', profile: standard.profile! }).standard).toMatchObject({
    visionModel: 'lecteur', transcriptionTokenLimit: 700, transcriptionPromptMode: 'ocr', transcriptionRepeatPenalty: 1.15,
    transcriptionPenaltyParameter: 'repeat_penalty', transcriptionFrequencyPenalty: .3,
  });
});

it('refuses unsupported combinations instead of adapting the published settings', () => {
  const result = (p: Partial<AiModelProfile['configuration']>) =>
    promotionIssue(configurationPromotion({ ...source, configuration: { ...source.configuration, ...p } }, 'diagram'));
  expect(result({ diagramGranularity: 'criterion' })).toMatch(/sous-critère/);
  expect(result({ criterionByCriterion: false })).toMatch(/par critère/);
  expect(result({ diagnosticStrategy: 'arbitrate' })).toMatch(/arbitrage/);
  expect(result({ hybridVisualChoice: false, hybridVisualLogprobs: true, sharedResponsesLab: true })).toMatch(/contexte mère/);
});
