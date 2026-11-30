import { aiModelRoles, type AiModelConfiguration, type AiModelOption, type AnalysisReasoningEffort } from './aiModelProfiles.ts';
import { isVisualDecisionModel } from './decisionModelCapabilities.ts';
import { hybridVisualLogprobIssue } from './hybridVisualLogprobs.ts';
import { aiTransport, responsesEndpoint, supportsLocalSystemOne } from './lmStudioTransport.ts';
import { supportsSharedResponsesContext } from './sharedResponsesContext.ts';

export type ConfigurationMethod = AiModelConfiguration['correctionMethod'] | 'hybrid-choice' | 'hybrid-logprobs';
export type ConfigurationPath = 'diagram' | 'copy' | 'evaluation' | 'laboratory';
export type ReasoningMode = 'default' | 'off' | AnalysisReasoningEffort;

type CompatibilityStatus = 'available' | 'not-applicable' | 'incompatible' | 'experimental' | 'unknown';
type Resolution = 'responses' | 'split' | 'independent' | 'generative';
interface Compatibility {
  status: CompatibilityStatus;
  explanation: string;
  resolution?: Resolution;
}

interface CompatibilityContext {
  path: ConfigurationPath;
  models?: readonly AiModelOption[];
  allowLabPreset?: boolean;
  sharedContextVerified?: boolean;
}

const result = (status: CompatibilityStatus, explanation: string, resolution?: Resolution): Compatibility =>
  ({ status, explanation, resolution });

export function configuredMethod(config: AiModelConfiguration): ConfigurationMethod {
  if (config.correctionMethod !== 'generative') return config.correctionMethod;
  if (config.hybridVisualChoice) return 'hybrid-choice';
  return config.hybridVisualLogprobs ? 'hybrid-logprobs' : 'generative';
}

export function isHybridMethod(method: ConfigurationMethod) {
  return method === 'hybrid-choice' || method === 'hybrid-logprobs';
}

export function methodSelection(config: AiModelConfiguration, choice: ConfigurationMethod): Partial<AiModelConfiguration> {
  if (choice === 'decision' || choice === 'visual-decision') return { correctionMethod: choice };
  if (choice === configuredMethod(config)) return {};
  return {
    correctionMethod: 'generative',
    hybridVisualChoice: choice === 'hybrid-choice',
    hybridVisualLogprobs: choice === 'hybrid-logprobs',
  };
}

export function configurationTransport(config: AiModelConfiguration) {
  const transport = aiTransport(config.apiCompatible, config.endpoint);
  const zoomAvailable = config.correctionMethod === 'generative' && (transport === 'lmstudio-chat' || transport === 'lmstudio-responses');
  return { transport, zoomAvailable, zoom: zoomAvailable && config.smartZoom === true };
}

export function reasoningOptions(configuration: AiModelConfiguration, models: readonly AiModelOption[]) {
  const { transport, zoom } = configurationTransport(configuration);
  const { apiCompatible, analysisThinking, analysisReasoningEffort } = configuration;
  const reasoningDefault = apiCompatible && configuration.omitReasoningParameter === true;
  const mode: ReasoningMode = reasoningDefault ? 'default'
    : analysisThinking ? apiCompatible ? analysisReasoningEffort ?? 'medium' : 'on' : 'off';
  const nativeOptions = transport === 'lmstudio-chat' && !zoom
    ? models.find(model => model.name === aiModelRoles(configuration).generativeModel)?.reasoningOptions : undefined;
  const enabledModes = (['on', 'low', 'medium', 'high'] as const).filter(effort =>
    effort === 'on' ? !apiCompatible || nativeOptions?.includes(effort) || mode === effort
      : apiCompatible && (!nativeOptions || nativeOptions.includes(effort) || mode === effort));
  return { mode, enabledModes, canDisable: !nativeOptions || nativeOptions.includes('off') || mode === 'off', nativeOptions };
}

export function configurationCompatibility(config: AiModelConfiguration, context: CompatibilityContext) {
  const { path, models = [], allowLabPreset, sharedContextVerified } = context;
  const { generativeModel, decisionModel } = aiModelRoles(config);
  const { transport, zoomAvailable } = configurationTransport(config);
  const method = configuredMethod(config);
  const generative = config.correctionMethod === 'generative';
  const split = isHybridMethod(method) || config.criterionByCriterion;
  const forCopy = path === 'copy';
  const forDiagram = path === 'diagram';
  const catalogueDecision = models.find(model => model.name === decisionModel);
  const catalogueGenerative = models.find(model => model.name === generativeModel);
  const onDiagram = result('not-applicable', 'Ce réglage s’applique aux schémas scientifiques traités directement sur les images.');
  const onGenerative = result('not-applicable', 'Ce réglage est utilisé par la correction générative.');
  const sameHostResponses = responsesEndpoint(config.endpoint);
  const responsesAction = sameHostResponses && supportsSharedResponsesContext({ apiCompatible: config.apiCompatible, endpoint: sameHostResponses })
    ? 'responses' : undefined;

  const vision = catalogueGenerative?.vision === false
    ? result('incompatible', 'Le catalogue indique que le modèle génératif sélectionné ne prend pas en charge les images.')
    : catalogueGenerative?.vision === true
      ? result('available', 'Le catalogue du serveur déclare la vision.')
      : result('unknown', 'La prise en charge des images reste à vérifier avec ce modèle.');
  const hybridIssue = hybridVisualLogprobIssue({ ...config, analysisModel: generativeModel, correctionMethod: 'generative' });
  const hybrid = (logprobs: boolean): Compatibility => {
    if (hybridIssue) return result('incompatible', hybridIssue);
    if (forCopy) return onDiagram;
    if (vision.status === 'incompatible') return vision;
    return result('experimental', logprobs
      ? 'La route de sonde est compatible. Les probabilités doivent être vérifiées sur ce modèle et ce serveur.'
      : 'La route de sonde est compatible. La réponse courte doit être vérifiée sur ce modèle et ce serveur.');
  };
  const systemOne = (visual: boolean): Compatibility => {
    if (forDiagram) return result('not-applicable', 'En Correction, ce parcours de schémas utilise une méthode générative.');
    if (!supportsLocalSystemOne(config)) return result('incompatible', 'System One requiert Ollama ou une route LM Studio locale.');
    if (!decisionModel.trim()) return result('unknown', 'Choisissez le modèle décisionnel en complément du modèle génératif.');
    if (visual && !(catalogueDecision?.vision ?? isVisualDecisionModel(decisionModel))) {
      return result(catalogueDecision?.vision === false ? 'incompatible' : 'unknown',
        'La compatibilité avec les images System One doit être confirmée pour cet identifiant.');
    }
    return catalogueDecision?.decision && !catalogueDecision.decisionInferred
      ? result('available', 'Modèle décisionnel déclaré par le catalogue local.')
      : result('unknown', 'Vérifiez la prise en charge de System One auprès de ce serveur.');
  };

  let sharedContext: Compatibility;
  if (!(allowLabPreset || path === 'laboratory')) {
    sharedContext = result('not-applicable', 'Le contexte mère partagé est réservé au laboratoire des schémas synthétiques.');
  } else if (!supportsSharedResponsesContext(config)) {
    const currentApi = transport === 'openai' ? 'Chat Completions' : transport === 'lmstudio-chat' ? 'Chat natif LM Studio'
      : transport === 'ollama' ? 'Ollama' : 'une adresse Responses non locale';
    sharedContext = result('incompatible', 'Ce profil utilise ' + currentApi + '. Le contexte mère requiert Responses sur un serveur local.', responsesAction);
  } else if (!generative || method === 'hybrid-logprobs' || method === 'hybrid-choice' && path !== 'laboratory') {
    sharedContext = result('incompatible', 'Le contexte mère nécessite une expérience générative sans sonde hybride.', 'generative');
  } else if (!generativeModel.trim()) {
    sharedContext = result('unknown', 'Renseignez un modèle génératif, puis vérifiez les branches Responses au laboratoire.');
  } else if (vision.status === 'incompatible') {
    sharedContext = vision;
  } else {
    sharedContext = result('experimental', sharedContextVerified
      ? 'Microtest réussi pour ce serveur et ce modèle. Le contexte mère reste réservé au laboratoire.'
      : 'Route Responses locale compatible en théorie. Le microtest des branches reste à effectuer sur ce serveur.');
  }

  const reasoning = reasoningOptions(config, models);
  const thinking = !generative ? onGenerative
    : reasoning.nativeOptions
      ? result(reasoning.nativeOptions.length ? 'available' : 'incompatible', reasoning.nativeOptions.length
        ? 'Niveaux déclarés par le catalogue Chat natif pour ce modèle.'
        : 'Le catalogue Chat natif ne publie aucun niveau pour ce modèle.')
      : result('unknown', 'Le fournisseur peut appliquer ses propres paramètres de raisonnement. Vérifiez le résultat sur le modèle utilisé.');

  return {
    methods: {
      generative: forDiagram || path === 'laboratory' ? vision : result('available', 'Utilise le modèle génératif du profil.'),
      'hybrid-choice': hybrid(false),
      'hybrid-logprobs': hybrid(true),
      decision: systemOne(false),
      'visual-decision': systemOne(true),
    },
    granularity: !generative ? onGenerative
      : forCopy ? result('available', 'Les copies transcrites utilisent le découpage par critère.')
        : result('available', isHybridMethod(method) ? 'Le mode hybride nécessite un découpage du barème.' : 'Le mode automatique utilise le barème du schéma.'),
    parallel: !generative ? onGenerative : forCopy ? onDiagram
      : !split ? result('incompatible', 'Le parallélisme nécessite de découper le barème.', 'split')
        : config.multimodalPrefixMode === 'sequential'
          ? result('incompatible', 'Le préfixe séquentiel impose une seule requête à la fois.', 'independent')
          : result('available', 'La valeur choisie fixe le plafond d’appels. Le moteur et le barème déterminent le nombre réellement exécuté.'),
    zoom: !generative ? onGenerative : forCopy ? onDiagram
      : !zoomAvailable ? result('incompatible', 'Le zoom nécessite Chat natif LM Studio ou Responses.')
        : catalogueGenerative?.tools === false ? result('unknown', 'Le catalogue indique un modèle sans entraînement aux appels d’outils. Vérifiez le zoom avec ce modèle.')
          : vision.status === 'incompatible' ? vision
            : result('available', 'Le modèle peut demander un recadrage local sur un schéma.'),
    thinking,
    prefix: !generative ? onGenerative : forCopy ? onDiagram
      : result('experimental', 'Le préfixe stable est préparé par Companion. La réutilisation du cache dépend du serveur.'),
    sharedContext,
  };
}

export function isRestricted(compatibility: Compatibility): boolean {
  return compatibility.status === 'incompatible' || compatibility.status === 'not-applicable';
}

export function compatibilityPatch(resolution: Exclude<Resolution, 'responses'>): Partial<AiModelConfiguration> {
  switch (resolution) {
    case 'split': return { criterionByCriterion: true };
    case 'independent': return { multimodalPrefixMode: undefined };
    case 'generative': return { correctionMethod: 'generative', hybridVisualChoice: false, hybridVisualLogprobs: false };
  }
}
