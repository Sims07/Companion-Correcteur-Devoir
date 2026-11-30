import { aiModelRoles, correctionModelFor, type AiModelConfiguration } from '../../domain/aiModelProfiles.ts';
import { aiTransport, supportsLocalSystemOne } from '../../domain/lmStudioTransport.ts';
import { canUseHybridVisualLogprobs } from '../../domain/hybridVisualLogprobs.ts';

export const correctionChoices = {
  generative: { label: 'Générative', description: 'Le modèle attribue les points et justifie ses décisions.' },
  'hybrid-choice': { label: 'Hybride décisionnelle', description: 'Teste chaque sous-critère par un choix court, puis approfondit avec le génératif si nécessaire. Schémas, expérimental.' },
  'hybrid-logprobs': { label: 'Hybride logprobs', description: 'Utilise les probabilités du modèle pour proposer les décisions les plus sûres. Schémas, expérimental.' },
  decision: { label: 'Décisionnelle sur texte', description: 'System One évalue les attendus à partir de la transcription.' },
  'visual-decision': { label: 'Décisionnelle sur images', description: 'System One reçoit les images directement avec un modèle compatible.' },
} as const;

export type CorrectionChoice = keyof typeof correctionChoices;
export const granularityLabels = { global: 'Correction globale', criterion: 'Par critère', subcriterion: 'Par sous-critère', auto: 'Automatique' } as const;
export type GranularityChoice = keyof typeof granularityLabels;

export const prefixLabels = {
  parallel: 'Départ parallèle immédiat',
  'first-useful': 'Première unité seule, puis parallèle',
  sequential: 'Séquentiel avec préfixe stable',
} as const;

export function configuredMethod(config: AiModelConfiguration): CorrectionChoice {
  if (config.correctionMethod !== 'generative') return config.correctionMethod;
  if (config.hybridVisualChoice) return 'hybrid-choice';
  return config.hybridVisualLogprobs ? 'hybrid-logprobs' : 'generative';
}

export function methodSelection(config: AiModelConfiguration, choice: CorrectionChoice): Partial<AiModelConfiguration> {
  if (choice === 'decision' || choice === 'visual-decision') return { correctionMethod: choice };
  // Hybrid methods may force a split at runtime. Preserve the stored granularity.
  if (choice === configuredMethod(config)) return {};
  return {
    correctionMethod: 'generative',
    hybridVisualChoice: choice === 'hybrid-choice',
    hybridVisualLogprobs: choice === 'hybrid-logprobs',
  };
}

export function configurationPresentation(config: AiModelConfiguration) {
  const transport = aiTransport(config.apiCompatible, config.endpoint);
  const method = configuredMethod(config);
  const generative = config.correctionMethod === 'generative';
  const hybrid = method === 'hybrid-choice' || method === 'hybrid-logprobs';
  const roles = aiModelRoles(config);
  const model = correctionModelFor(config.correctionMethod, roles);
  const canUseHybrid = canUseHybridVisualLogprobs({
    endpoint: config.endpoint, apiCompatible: config.apiCompatible, analysisModel: roles.generativeModel, correctionMethod: 'generative',
  });
  const zoomAvailable = generative && (transport === 'lmstudio-chat' || transport === 'lmstudio-responses');
  const zoom = zoomAvailable && config.smartZoom === true;
  const split = generative && (hybrid || config.criterionByCriterion);
  const granularity: GranularityChoice = method === 'hybrid-choice' ? 'subcriterion'
    : split ? config.diagramGranularity ?? 'auto' : 'global';
  const provider = transport === 'ollama' ? 'Ollama local' : transport === 'openai' ? 'Serveur compatible OpenAI' : 'LM Studio';
  const api = transport === 'ollama' ? 'Ollama' : transport === 'openai' ? 'Chat Completions'
    : transport === 'lmstudio-responses' ? 'Responses (schémas)' : zoom ? 'Responses (schémas avec zoom)' : 'Chat natif (schémas)';
  const reasoningDefault = config.apiCompatible && config.omitReasoningParameter === true;
  const thinking = reasoningDefault ? 'Défaut du modèle'
    : transport === 'lmstudio-chat' && zoom && !config.analysisThinking ? 'Défaut du modèle (schémas avec zoom)'
    : config.analysisThinking ? 'Activé' : 'Désactivé';
  const incompatibleMethod = hybrid ? !canUseHybrid : !generative && !supportsLocalSystemOne(config);
  const concurrency = config.criterionConcurrency ?? 1;

  return {
    method, generative, hybrid, canUseHybrid, granularity, zoom, zoomAvailable, reasoningDefault, split, transport,
    summary: {
      'Fournisseur': provider,
      'Modèle': model.trim() || 'À choisir',
      'Transcription': method === 'visual-decision' ? 'Non applicable' : config.visionModel.trim() || 'À choisir si nécessaire',
      'API': api,
      'Méthode': correctionChoices[method].label + (incompatibleMethod ? ' · incompatible' : ''),
      'Granularité': generative ? granularityLabels[granularity] : 'Non applicable',
      'Parallélisme': !generative ? 'Non applicable' : !split || config.multimodalPrefixMode === 'sequential' ? '×1'
        : concurrency === 'auto' ? 'Automatique' : '×' + concurrency,
      'Zoom': !generative ? 'Non applicable' : !zoomAvailable && config.smartZoom ? 'Incompatible' : zoom ? 'Activé' : 'Désactivé',
      'Thinking': generative ? thinking : 'Non applicable',
      'Contexte': !generative ? 'Non applicable' : config.multimodalPrefixMode ? 'Préfixe multimodal stable · ' + prefixLabels[config.multimodalPrefixMode] : 'Requêtes indépendantes',
    },
  };
}
