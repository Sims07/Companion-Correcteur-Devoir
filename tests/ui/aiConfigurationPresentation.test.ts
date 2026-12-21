import { describe, expect, it } from 'vitest';
import { defaultAiModelConfiguration, parseAiModelConfiguration } from '../../src/shared/domain/aiModelProfiles.ts';
import { configurationPresentation, effectiveConfiguration, methodSelection, observedConfiguration } from '../../src/shared/ui/components/aiConfigurationPresentation.ts';

describe('AI configuration presentation', () => {
  it('uses existing defaults for missing profile settings', () => {
    const { summary } = configurationPresentation(defaultAiModelConfiguration);
    expect(summary).toMatchObject({
      'Modèle': 'À choisir', 'API': 'Chat natif (schémas)', 'Méthode': 'Générative', 'Granularité': 'Automatique',
      'Parallélisme': '×1', 'Thinking': 'Désactivé', 'Contexte': 'Requêtes indépendantes',
    });
  });

  it('honors historical identifiers, expert overrides and saved choices across method changes', () => {
    const config = parseAiModelConfiguration(JSON.stringify({
      analysisModel: 'qwen/qwen3.8-27b@4bit', visionModel: 'historical-ocr',
      criterionByCriterion: false, diagramGranularity: 'criterion', criterionConcurrency: 8,
      analysisTemperature: 0, analysisTopK: 64, multimodalPrefixMode: 'first-useful', hybridVisualChoice: true,
      apiCompatible: true, endpoint: 'http://localhost:1234/api/v1/chat', smartZoom: true,
    }));
    expect(configurationPresentation(config).summary).toMatchObject({
      'Modèle': 'qwen/qwen3.8-27b@4bit', 'Transcription': 'historical-ocr', 'API': 'Responses (schémas avec zoom)',
      'Granularité': 'Par sous-critère', 'Parallélisme': '×8', 'Thinking': 'Désactivé',
    });
    const updated = { ...config, ...methodSelection(config, 'generative') };
    expect(updated).toMatchObject({
      analysisTemperature: 0, analysisTopK: 64, visionModel: 'historical-ocr', hybridVisualChoice: false,
      criterionByCriterion: false, diagramGranularity: 'criterion', criterionConcurrency: 8,
    });
    expect(configurationPresentation(updated).summary.Granularité).toBe('Correction globale');
  });

  it('distinguishes provider defaults, incompatibility and non-applicability', () => {
    const config = {
      ...defaultAiModelConfiguration, apiCompatible: true, endpoint: 'https://example.com/v1/chat/completions',
      omitReasoningParameter: true, smartZoom: true, hybridVisualLogprobs: true, analysisModel: 'model-id',
    };
    expect(configurationPresentation(config).summary).toMatchObject({
      'Méthode': 'Hybride logprobs · incompatible', 'Zoom': 'Incompatible', 'Thinking': 'Défaut du modèle',
    });
    expect(configurationPresentation({ ...config, correctionMethod: 'visual-decision' }).summary).toMatchObject({
      'Méthode': 'Décisionnelle sur images · incompatible', 'Zoom': 'Non applicable', 'Transcription': 'Non applicable',
    });
  });
});

it('reports the transport captured for analysis and excludes reading and aggregate rows', () => {
  expect(observedConfiguration([
    { stage: 'reading', requestMetadata: { transport: 'openai', reasoningControl: 'off', options: { generationTokenLimit: 1 } } },
    { stage: 'analysis', requestCount: 3, requestMetadata: { transport: 'openai', options: { generationTokenLimit: 99 } } },
    { stage: 'analysis', requestMetadata: { transport: 'lmstudio-responses', reasoningControl: 'off',
      options: { generationTokenLimit: 4096, temperature: 0 } } },
  ])).toMatchObject({ 'API observée': 'Responses', 'Appels d’analyse relevés': '1', 'Température rapportée': '0' });
});


it('shows System One as the scoring API and reports its restriction on direct scientific assignments', () => {
  const config = { ...defaultAiModelConfiguration, correctionMethod: 'visual-decision' as const, analysisModel: 'decision' };
  expect(effectiveConfiguration(config, 'copy').execution.API).toBe('System One');
  expect(effectiveConfiguration(config, 'diagram').execution.Méthode).toBe('Indisponible');
  expect(observedConfiguration([{ stage: 'analysis', requestMetadata: {
    transport: 'system-one', options: { generationTokenLimit: 0 },
  } }])).toMatchObject({ 'API observée': 'System One', 'Plafond de sortie rapporté': 'Non relevé' });
});
