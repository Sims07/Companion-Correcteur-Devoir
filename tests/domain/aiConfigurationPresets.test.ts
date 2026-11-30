import { describe, expect, it } from 'vitest';
import { configurationCompatibility, compatibilityPatch, configuredMethod } from '../../src/shared/domain/aiConfigurationCompatibility.ts';
import { buildAiPreset } from '../../src/shared/domain/aiConfigurationPresets.ts';
import { recommendAiConfiguration } from '../../src/shared/domain/aiConfigurationRecommendation.ts';
import { concurrencyProfileKey } from '../../src/shared/domain/concurrencyCalibration.ts';
import { defaultAiModelConfiguration, parseAiModelConfiguration, parseAiModelProfiles } from '../../src/shared/domain/aiModelProfiles.ts';

const profile = {
  ...defaultAiModelConfiguration,
  apiCompatible: true, endpoint: 'http://localhost:1234/v1/responses', apiKey: 'secret',
  analysisModel: 'qwen-27b', generativeModel: 'qwen-27b', visionModel: 'reader',
  analysisThinking: true, analysisReasoningEffort: 'high' as const, analysisTemperature: 0, analysisTopK: 64,
  contextLength: 20000, gradingOutputTokens: 4096, smartZoomCopyBudget: 8,
};

describe('AI compatibility', () => {
  it.each([
    ['http://localhost:1234/v1/responses', 'experimental', 'available', 'experimental'],
    ['http://localhost:1234/api/v1/chat', 'experimental', 'available', 'incompatible'],
    ['http://localhost:1234/v1/chat/completions', 'experimental', 'incompatible', 'incompatible'],
    ['https://provider.test/v1/chat/completions', 'incompatible', 'incompatible', 'incompatible'],
    ['https://provider.test/v1/responses', 'incompatible', 'available', 'incompatible'],
  ])('evaluates the routes from %s', (endpoint, hybrid, zoom, shared) => {
    const result = configurationCompatibility({ ...profile, endpoint }, { path: 'laboratory' });
    expect(result.methods['hybrid-choice'].status).toBe(hybrid);
    expect(result.methods['hybrid-logprobs'].status).toBe(hybrid);
    expect(result.zoom.status).toBe(zoom);
    expect(result.sharedContext.status).toBe(shared);
  });

  it('distinguishes an unknown model, an API match and a successful microtest', () => {
    const theoretical = configurationCompatibility(profile, { path: 'laboratory' });
    const tested = configurationCompatibility(profile, { path: 'laboratory', sharedContextVerified: true, models: [{ name: profile.analysisModel, vision: true }] });
    expect(theoretical.methods.generative.status).toBe('unknown');
    expect(theoretical.thinking.status).toBe('unknown');
    expect(theoretical.sharedContext.explanation).toContain('en théorie');
    expect(tested.sharedContext.explanation).toContain('Microtest réussi');
    expect(tested.sharedContext.status).toBe('experimental');
    expect(configurationCompatibility(profile, { path: 'copy' }).sharedContext.status).toBe('not-applicable');
  });

  it('proposes explicit resolutions and keeps an incompatible saved preference', () => {
    const config = { ...profile, criterionByCriterion: false, sharedResponsesLab: true, endpoint: 'http://localhost:1234/api/v1/chat' };
    const options = configurationCompatibility(config, { path: 'laboratory' });
    expect(options.sharedContext.resolution).toBe('responses');
    expect(options.parallel.resolution).toBe('split');
    const patched = { ...config, ...compatibilityPatch('split'), multimodalPrefixMode: 'sequential' as const };
    expect(configurationCompatibility(patched, { path: 'laboratory' }).parallel.resolution).toBe('independent');
    expect(compatibilityPatch('independent')).toEqual({ multimodalPrefixMode: undefined });
    expect(parseAiModelConfiguration(JSON.stringify(config)).sharedResponsesLab).toBe(true);
    expect(parseAiModelProfiles(JSON.stringify([{ id: 'p', name: 'P', mode: 'single', updatedAt: 'today', configuration: config }]))[0]?.configuration.sharedResponsesLab).toBe(true);
  });
});

describe('AI presets', () => {
  const laboratory = { path: 'laboratory' as const };

  it('configures quick grading without touching connection identifiers, expert parameters or the original profile', () => {
    const config = { ...profile, smartZoom: true, multimodalPrefixMode: 'sequential' as const };
    const { patch } = buildAiPreset('quick', config, laboratory);
    expect(patch).toMatchObject({ correctionMethod: 'generative', analysisThinking: false, smartZoom: false, diagramGranularity: 'subcriterion', criterionConcurrency: 4, multimodalPrefixMode: undefined });
    for (const key of ['endpoint', 'apiKey', 'apiCompatible', 'analysisModel', 'generativeModel', 'visionModel', 'analysisReasoningEffort',
      'analysisTemperature', 'analysisTopK', 'contextLength', 'gradingOutputTokens', 'smartZoomCopyBudget'] as const) {
      expect(patch).not.toHaveProperty(key);
    }
    expect(config).toMatchObject({ smartZoom: true, multimodalPrefixMode: 'sequential' });
    expect(buildAiPreset('quick', { ...profile, endpoint: 'http://localhost:1234/api/v1/chat' },
      { ...laboratory, models: [{ name: profile.analysisModel, reasoningOptions: ['high'] }] }).patch).not.toHaveProperty('analysisThinking');
  });

  it('builds detailed, exclusive hybrid, and laboratory-only configurations', () => {
    const thorough = buildAiPreset('thorough', profile, laboratory).patch;
    expect(thorough).toMatchObject({ detailedJustifications: true, diagramGranularity: 'auto', smartZoom: true });
    expect(buildAiPreset('thorough', profile, { path: 'copy' }).patch).not.toHaveProperty('smartZoom');
    const decision = { ...profile, ...buildAiPreset('hybrid-choice', profile, laboratory).patch };
    expect(configuredMethod(decision)).toBe('hybrid-choice');
    expect(buildAiPreset('hybrid-logprobs', decision, laboratory).patch).toMatchObject({ hybridVisualChoice: false, hybridVisualLogprobs: true });
    expect(buildAiPreset('cache', decision, laboratory).patch).toMatchObject({ hybridVisualChoice: false, sharedResponsesLab: true, criterionConcurrency: 4 });
    expect(buildAiPreset('cache', profile, { path: 'diagram' }).eligibility?.status).toBe('not-applicable');
    expect(buildAiPreset('custom', profile, laboratory).patch).toEqual({});
  });
});

it('scopes calibration recommendations to the model, route, profile parameters and grouped experiment', () => {
  const config = { ...profile, diagramGranularity: 'criterion' as const };
  const expected = concurrencyProfileKey(config, 4);
  const read = (key: string) => key === expected ? '4' : null;
  const path = { path: 'diagram' as const };
  expect(recommendAiConfiguration(config, path, 4, read)).toMatchObject({ source: 'Calibration locale du laboratoire', level: 4, scope: expect.stringContaining('A, B et C') });
  for (const mismatch of [
    { ...config, generativeModel: 'gemma' },
    { ...config, endpoint: 'http://localhost:1234/api/v1/chat' },
    { ...config, diagramGranularity: 'subcriterion' as const },
    { ...config, analysisTemperature: .7 },
    { ...config, detailedJustifications: true },
  ]) {
    expect(recommendAiConfiguration(mismatch, path, 4, read).source).toBe('Conseil générique');
  }
  expect(recommendAiConfiguration(config, { path: 'copy' }, 4, read).source).toBe('Conseil générique');
  expect(recommendAiConfiguration(config, path, 4, () => '1').level).toBeUndefined();
  const thorough = { ...config, detailedJustifications: true };
  expect(recommendAiConfiguration(thorough, path, 4,
    key => key === concurrencyProfileKey(thorough, 4) ? '2' : null).level).toBe(2);
});
