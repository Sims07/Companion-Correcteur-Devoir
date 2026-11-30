import { resolveDiagramGranularity } from "../../domain/criterionConcurrency.ts";
import { resolveCriterionLevel } from "../../domain/concurrencyCalibration.ts";
import type { ConfigurationPath } from "../../domain/aiConfigurationCompatibility.ts";
import { aiModelRoles, correctionModelFor, type AiModelConfiguration } from '../../domain/aiModelProfiles.ts';
import { configurationCompatibility, configurationTransport, configuredMethod, isHybridMethod, isRestricted, type ConfigurationMethod } from '../../domain/aiConfigurationCompatibility.ts';
export { methodSelection } from '../../domain/aiConfigurationCompatibility.ts';

export const correctionChoices = {
  generative: { label: 'Générative', description: 'Le modèle attribue les points et justifie ses décisions.' },
  'hybrid-choice': { label: 'Hybride décisionnelle', description: 'Teste chaque sous-critère par un choix court, puis approfondit avec le génératif si nécessaire. Schémas, expérimental.' },
  'hybrid-logprobs': { label: 'Hybride logprobs', description: 'Utilise les probabilités du modèle pour proposer les décisions les plus sûres. Schémas, expérimental.' },
  decision: { label: 'Décisionnelle sur texte', description: 'System One évalue les attendus à partir de la transcription.' },
  'visual-decision': { label: 'Décisionnelle sur images', description: 'System One reçoit les images directement avec un modèle compatible.' },
} as const;

export type CorrectionChoice = ConfigurationMethod;
export const granularityLabels = { global: 'Correction globale', criterion: 'Par critère', subcriterion: 'Par sous-critère', auto: 'Automatique' } as const;
export type GranularityChoice = keyof typeof granularityLabels;

export const prefixLabels = {
  parallel: 'Départ parallèle immédiat',
  'first-useful': 'Première unité seule, puis parallèle',
  sequential: 'Séquentiel avec préfixe stable',
} as const;

export function configurationPresentation(config: AiModelConfiguration) {
  const { transport, zoom, zoomAvailable } = configurationTransport(config);
  const method = configuredMethod(config);
  const generative = config.correctionMethod === 'generative';
  const hybrid = isHybridMethod(method);
  const roles = aiModelRoles(config);
  const model = correctionModelFor(config.correctionMethod, roles);
  const compatibility = configurationCompatibility(config, { path: 'evaluation' });
  const split = generative && (hybrid || config.criterionByCriterion);
  const granularity: GranularityChoice = method === 'hybrid-choice' ? 'subcriterion'
    : split ? config.diagramGranularity ?? 'auto' : 'global';
  const provider = transport === 'ollama' ? 'Ollama local' : transport === 'openai' ? 'Serveur compatible OpenAI' : 'LM Studio';
  const api = !generative ? 'System One' : transport === 'ollama' ? 'Ollama' : transport === 'openai' ? 'Chat Completions'
    : transport === 'lmstudio-responses' ? 'Responses (schémas)' : zoom ? 'Responses (schémas avec zoom)' : 'Chat natif (schémas)';
  const reasoningDefault = config.apiCompatible && config.omitReasoningParameter === true;
  const thinking = reasoningDefault ? 'Défaut du modèle'
    : config.analysisThinking ? 'Activé' : 'Désactivé';
  const incompatibleMethod = isRestricted(compatibility.methods[method]);
  const concurrency = config.criterionConcurrency ?? 1;

  return {
    method, generative, hybrid, granularity, zoom, zoomAvailable, reasoningDefault, split, transport,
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

export function requestedConfiguration(config: AiModelConfiguration) {
  const { summary, transport } = configurationPresentation(config);
  const api = transport === 'lmstudio-chat' ? 'Chat natif LM Studio' : transport === 'lmstudio-responses' ? 'Responses'
    : transport === 'ollama' ? 'Ollama' : 'Chat Completions';
  return {
    'Fournisseur': summary.Fournisseur,
    'API': api,
    'Modèle': summary.Modèle,
    'Transcription': summary.Transcription,
    'Méthode': correctionChoices[configuredMethod(config)].label,
    'Granularité': config.criterionByCriterion ? granularityLabels[config.diagramGranularity ?? 'auto'] : granularityLabels.global,
    'Ordonnancement': config.callScheduling === 'synchronized-waves' ? 'Vagues synchronisées' : 'Continu',
    'Parallélisme': config.criterionConcurrency === 'auto' ? 'Automatique' : '×' + (config.criterionConcurrency ?? 1),
    'Zoom': config.smartZoom ? 'Activé' : 'Désactivé',
    'Thinking': config.apiCompatible && config.omitReasoningParameter ? 'Défaut du modèle'
      : config.analysisThinking ? 'Activé' + (config.apiCompatible ? ' · ' + (config.analysisReasoningEffort ?? 'medium') : '') : 'Désactivé',
    'Justifications': config.detailedJustifications ? 'Détaillées' : 'Standard',
    'Contexte': config.multimodalPrefixMode ? prefixLabels[config.multimodalPrefixMode] : 'Requêtes indépendantes',
    'Contexte mère': config.sharedResponsesCorrection ? 'Demandé pour la correction locale'
      : config.sharedResponsesLab ? 'Demandé pour le laboratoire' : 'Désactivé',
    'Température': String(config.analysisTemperature ?? 'Défaut du modèle'),
    'Top P': String(config.analysisTopP ?? 'Défaut du modèle'),
    'Top K': String(config.analysisTopK ?? 'Défaut du modèle'),
    'Plafond de sortie': String(config.gradingOutputTokens ?? 'Automatique'),
    'Contexte Chat natif': String(config.contextLength ?? 'Défaut du serveur'),
  };
}

export function effectiveConfiguration(config: AiModelConfiguration, path: ConfigurationPath, criterionCount?: number) {
  const { summary, method, split, generative } = configurationPresentation(config);
  const compatibility = configurationCompatibility(config, { path });
  const adaptations: string[] = [];
  const execution: Record<string, string> = { ...summary, Justifications: generative ? requestedConfiguration(config).Justifications : 'Non applicable' };
  if (path === 'copy') {
    if (generative) {
      execution.API = config.apiCompatible ? 'Chat Completions' : 'Ollama';
      execution.Granularité = 'Par critère pour le barème structuré';
      execution.Parallélisme = '×1';
      execution.Zoom = 'Non applicable';
      execution.Contexte = 'Transcription puis analyse';
      execution.Thinking = config.apiCompatible && config.omitReasoningParameter ? 'Défaut du modèle' : config.analysisThinking ? 'Activé' : 'Désactivé';
      if (isHybridMethod(method)) {
        execution.Méthode = correctionChoices.generative.label;
        adaptations.push(compatibility.methods[method].explanation);
      }
      if (config.smartZoom || config.multimodalPrefixMode || config.diagramGranularity === 'subcriterion')
        adaptations.push('La copie transcrite utilise les critères et la route textuelle du fournisseur.');
    }
  } else if (path === 'diagram' && !generative) {
    execution.Méthode = 'Indisponible';
    execution.API = 'Non applicable';
    adaptations.push(compatibility.methods[method].explanation);
  } else if (path === 'diagram' && split && criterionCount && !isRestricted(compatibility.methods[method])) {
    const level = resolveCriterionLevel(config, criterionCount);
    const granularity = method === 'hybrid-choice' ? 'subcriterion'
      : resolveDiagramGranularity(config.diagramGranularity, level, criterionCount);
    execution.Granularité = granularityLabels[granularity];
    execution.Parallélisme = '×' + (config.multimodalPrefixMode === 'sequential' ? 1 : level) + ' maximum';
    if (level === 1 && granularity === 'criterion' && !config.multimodalPrefixMode && configurationTransport(config).transport.startsWith('lmstudio-'))
      execution.Contexte = 'Conversation séquentielle selon la route du schéma';
  } else if (path === 'evaluation' || path === 'laboratory') {
    adaptations.push('La méthode de test sélectionnée fixe les adaptations du protocole. Les réglages réellement exécutés figurent dans son rapport.');
    if (path === 'laboratory' && config.sharedResponsesLab && !isRestricted(compatibility.sharedContext)) {
      execution.Contexte = 'Contexte mère présélectionné · expérimental';
      execution.Granularité = granularityLabels.subcriterion;
      execution.Parallélisme = config.criterionConcurrency === 'auto' ? '×4 par défaut pour cet essai' : '×' + (config.criterionConcurrency ?? 4) + ' maximum';
    }
  }
  if (path !== 'laboratory' && config.sharedResponsesLab) adaptations.push('Le contexte mère est réservé au laboratoire de schémas synthétiques.');
  return { execution, adaptations };
}

type ObservedAnalysis = {
  stage?: string;
  requestCount?: number;
  requestMetadata?: {
    transport?: 'ollama' | 'openai' | 'lmstudio-chat' | 'lmstudio-responses' | 'system-one';
    reasoningControl?: 'default' | 'on' | 'off';
    options: { generationTokenLimit: number; temperature?: number; topP?: number; topK?: number };
  };
};

/** Use only captured grading calls and allowlisted fields from their request metadata. */
export function observedConfiguration(calls: readonly ObservedAnalysis[]): Record<string, string> | undefined {
  const requests = calls.flatMap(call => call.stage === 'analysis' && !call.requestCount && call.requestMetadata ? [call.requestMetadata] : []);
  if (!requests.length) return undefined;
  const apiLabels = { 'lmstudio-responses': 'Responses', 'lmstudio-chat': 'Chat natif LM Studio',
    openai: 'Chat Completions', ollama: 'Ollama', 'system-one': 'System One' };
  const reasoningLabels = { default: 'Défaut du fournisseur', on: 'Activé', off: 'Désactivé' };
  const observed = (values: (string | number | undefined)[]) =>
    Array.from(new Set(values.filter(value => value !== undefined))).join(' / ') || 'Non relevé';
  return {
    'Appels d’analyse relevés': String(requests.length),
    'API observée': observed(requests.map(request => request.transport && apiLabels[request.transport])),
    'Thinking demandé dans les appels': observed(requests.map(request => request.reasoningControl && reasoningLabels[request.reasoningControl])),
    'Plafond de sortie rapporté': observed(requests.map(request => request.transport === 'system-one' ? undefined : request.options.generationTokenLimit)),
    'Température rapportée': observed(requests.map(request => request.options.temperature)),
    'Top P rapporté': observed(requests.map(request => request.options.topP)),
    'Top K rapporté': observed(requests.map(request => request.options.topK)),
  };
}
