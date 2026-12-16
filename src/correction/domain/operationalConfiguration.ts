import { resolveExecutionPlan, selectOperationalMethod, type Capability, type ExecutionProfile, type ModelBinding, type OperationalSelection, type PublishedMethod } from '../../ai-engine/api/profile.ts';
import { aiModelRoles, defaultAiModelConfiguration, type AiModelConfiguration, type AiModelOption } from '../../shared/domain/aiModelProfiles.ts';
import { aiTransport, endpointForTransport, isPrivateInferenceEndpoint, supportsLocalSystemOne } from '../../shared/domain/lmStudioTransport.ts';
import { supportsSharedResponsesContext } from '../../shared/domain/sharedResponsesContext.ts';
import { hybridVisualLogprobIssue } from '../../shared/domain/hybridVisualLogprobs.ts';
import { isNativeDecisionModel, isVisualDecisionModel } from '../../shared/domain/decisionModelCapabilities.ts';
import type { CorrectionMethod } from '../../shared/domain/correctionMethod.ts';
import { personalCandidate, type PersonalWorkload, type PersonalCorrectionMethod } from './personalCorrectionMethod.ts';

export type TeacherProvider = 'ollama' | 'lmstudio' | 'compatible';
export interface TeacherConnection { provider: TeacherProvider; address: string; token: string }
export interface TeacherModel {
  model: string;
  enabled?: boolean;
  connection?: TeacherConnection;
  useSeparateConnection?: boolean;
}
export type ProfileRevision = PublishedMethod;
export const correctionWorkloads = ['standard', 'diagram', 'mixed'] as const;
export type CorrectionWorkload = typeof correctionWorkloads[number];
export type MethodAssignments = Partial<Record<CorrectionWorkload, ProfileRevision[]>>;
export interface OperationalConfiguration {
  primary: TeacherConnection & { model: string };
  diagram?: TeacherModel;
  decision?: TeacherModel;
  transcription?: string;
  /** Legacy unscoped choices, kept verbatim for an explicit migration decision. */
  adopted: ProfileRevision[];
  /** A present, empty category means Standard (or scoped routing for mixed). */
  assignments?: MethodAssignments;
  standardOverrides?: Partial<Record<CorrectionWorkload, boolean>>;
  personalMethods?: Partial<Record<PersonalWorkload, PersonalCorrectionMethod>>;
}
export type OperationalInferenceSettings = Pick<AiModelConfiguration,
  'endpoint' | 'apiCompatible' | 'apiKey' | 'analysisModel' | 'visionModel' | 'criterionByCriterion'
  | 'criterionConcurrency' | 'diagramGranularity' | 'callScheduling' | 'omitReasoningParameter'
  | 'contextLength' | 'gradingOutputTokens' | 'analysisTemperature' | 'analysisTopP' | 'analysisTopK'
  | 'historicalZoom' | 'independentDiagramContext' | 'reviewDiagramFacts'
  | 'smartZoomCopyBudget' | 'smartZoomRejections' | 'inspectionConcurrency' | 'detailedJustifications'
  | 'smartZoom' | 'smartZoomBudget' | 'multimodalPrefixMode' | 'sharedResponsesCorrection'
  | 'hybridVisualChoice' | 'hybridVisualLogprobs'
  > & Partial<Pick<AiModelConfiguration, 'transcriptionTokenLimit' | 'transcriptionPromptMode'
  | 'transcriptionRepeatPenalty' | 'transcriptionPenaltyParameter' | 'transcriptionFrequencyPenalty'>> & {
  correctionMethod: CorrectionMethod;
  textCriteriaExecution?: import('./personalCorrectionMethod.ts').TextCriteriaExecution;
  decisionConnection?: ReturnType<typeof operationalTransport>;
  thinking: boolean;
  thinkingLevel?: AiModelConfiguration['analysisReasoningEffort'];
};
export type OperationalCatalogues = Partial<Record<'primary' | 'diagram' | 'decision', readonly AiModelOption[]>>;
export interface CorrectionExecutionSnapshot {
  revision: string;
  profile: ExecutionProfile;
  standard: OperationalInferenceSettings;
  diagram: OperationalInferenceSettings;
  /** Absent in older saved runs; snapshots are never rewritten. */
  methods?: { workload: CorrectionWorkload; standard?: OperationalSelection; diagram?: OperationalSelection; mixed?: OperationalSelection };
}

export const standardRevision = 'standard-v1';
export const defaultTeacherAddress: Record<TeacherProvider, string> = {
  ollama: 'http://localhost:11434',
  lmstudio: 'http://localhost:1234',
  compatible: '',
};

export function migrateOperationalConfiguration(legacy: AiModelConfiguration): OperationalConfiguration {
  const { generativeModel, decisionModel } = aiModelRoles(legacy);
  const transport = aiTransport(legacy.apiCompatible, legacy.endpoint);
  const provider = transport === 'ollama' ? 'ollama' : transport === 'openai' ? 'compatible' : 'lmstudio';
  return {
    primary: { provider, address: legacy.endpoint, token: legacy.apiKey, model: generativeModel || legacy.visionModel },
    ...(legacy.visionModel && legacy.visionModel !== generativeModel ? { transcription: legacy.visionModel } : {}),
    ...(decisionModel ? { decision: { model: decisionModel } } : {}),
    adopted: [],
  };
}

export function operationalTransport(connection: TeacherConnection) {
  const address = connection.address.trim();
  const apiCompatible = connection.provider !== 'ollama';
  const transport = aiTransport(apiCompatible, address);
  const endpoint = !address ? '' : connection.provider === 'lmstudio'
    ? endpointForTransport(address, transport, transport === 'lmstudio-responses' ? 'lmstudio-responses' : 'lmstudio-chat')
    : connection.provider === 'compatible' && /\/v1\/?$/.test(address)
      ? address.replace(/\/$/, '') + '/chat/completions' : address;
  return { endpoint, apiCompatible, apiKey: connection.token.trim() };
}

export function checkOperationalAddress(connection: TeacherConnection) {
  const { endpoint } = operationalTransport(connection);
  try {
    const url = new URL(endpoint);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error();
  } catch {
    throw new Error('Saisissez une adresse de serveur HTTP ou HTTPS valide.');
  }
}

function bindingFor(id: 'diagram' | 'decision', model: TeacherModel | undefined): ModelBinding | undefined {
  if (!model?.model.trim() || model.enabled === false) return;
  return { connectionId: model.connection && model.useSeparateConnection !== false ? id : 'primary', model: model.model };
}

function bindings(configuration: OperationalConfiguration) {
  const primary = { connectionId: 'primary', model: configuration.primary.model };
  const decision = bindingFor('decision', configuration.decision);
  return {
    generation: primary,
    diagram: bindingFor('diagram', configuration.diagram) ?? primary,
    transcription: { ...primary, model: configuration.transcription || primary.model },
    ...(decision && { decision }),
  };
}

function connectionFor(configuration: OperationalConfiguration, binding: ModelBinding) {
  if (binding.connectionId === 'diagram' || binding.connectionId === 'decision') {
    const model = configuration[binding.connectionId];
    if (model?.connection && model.enabled !== false && model.useSeparateConnection !== false) return model.connection;
  }
  return configuration.primary;
}

function catalogueFor(configuration: OperationalConfiguration, catalogues: OperationalCatalogues, binding: ModelBinding): Capability[] {
  const connection = operationalTransport(connectionFor(configuration, binding));
  const models = catalogues[binding.connectionId as keyof OperationalCatalogues];
  const model = models?.find(item => item.name === binding.model);
  if (models !== undefined && !model) return [];
  const decision = model?.decision ?? isNativeDecisionModel(binding.model);
  const route = aiTransport(connection.apiCompatible, connection.endpoint);
  const lmStudio = route === 'lmstudio-chat' || route === 'lmstudio-responses';
  const visual = model?.vision ?? (!decision || isVisualDecisionModel(binding.model));
  return [
    ...(!decision ? ['generation' as const] : []),
    ...(visual ? ['vision' as const] : []),
    ...(decision && supportsLocalSystemOne(connection) ? ['decision' as const] : []),
    ...(!decision && lmStudio ? ['zoom' as const] : []),
    ...(!decision && supportsSharedResponsesContext(connection) ? ['shared-context' as const] : []),
    ...(!decision && !hybridVisualLogprobIssue({ ...connection, analysisModel: binding.model, correctionMethod: 'generative' }) ? ['logprobs' as const, 'visual-choice' as const] : []),
  ];
}

function defaultProfile(configuration: OperationalConfiguration): ExecutionProfile {
  const { decision: _decision, ...roles } = bindings(configuration);
  return { version: 1, roles, strategy: 'generative', scheduling: 'continuous', concurrency: 1,
    granularity: 'auto', required: [], fallback: 'none' };
}

function settingsFor(configuration: OperationalConfiguration, profile: ExecutionProfile, binding: ModelBinding, visionModel: string): OperationalInferenceSettings {
  const p = profile.parameters;
  const strategy = profile.strategy;
  return {
    ...operationalTransport(connectionFor(configuration, binding)),
    analysisModel: binding.model, visionModel,
    correctionMethod: strategy === 'decision' || strategy === 'visual-decision' ? strategy : 'generative',
    criterionByCriterion: p?.criterionByCriterion ?? true, criterionConcurrency: profile.concurrency,
    diagramGranularity: profile.granularity, callScheduling: profile.scheduling,
    ...(p?.transcriptionTokenLimit !== undefined && { transcriptionTokenLimit: p.transcriptionTokenLimit }),
    ...(p?.transcriptionPromptMode !== undefined && { transcriptionPromptMode: p.transcriptionPromptMode }),
    ...(p?.transcriptionRepeatPenalty !== undefined && { transcriptionRepeatPenalty: p.transcriptionRepeatPenalty }),
    ...(p?.transcriptionPenaltyParameter !== undefined && { transcriptionPenaltyParameter: p.transcriptionPenaltyParameter }),
    ...(p?.transcriptionFrequencyPenalty !== undefined && { transcriptionFrequencyPenalty: p.transcriptionFrequencyPenalty }),
    thinking: p?.thinking ?? false, thinkingLevel: p?.reasoningEffort,
    omitReasoningParameter: p?.omitReasoningParameter, contextLength: p?.contextLength,
    gradingOutputTokens: p?.outputTokens, analysisTemperature: p?.temperature, analysisTopP: p?.topP,
    analysisTopK: p?.topK, smartZoom: p?.smartZoom, smartZoomBudget: p?.zoomBudget,
    historicalZoom: p?.historicalZoom, independentDiagramContext: p?.independentDiagramContext, reviewDiagramFacts: p?.reviewDiagramFacts,
    smartZoomCopyBudget: p?.smartZoomCopyBudget, smartZoomRejections: p?.smartZoomRejections,
    inspectionConcurrency: p?.inspectionConcurrency, detailedJustifications: p?.detailedJustifications,
    multimodalPrefixMode: p?.prefixMode, sharedResponsesCorrection: p?.sharedContext,
    hybridVisualChoice: strategy === 'hybrid-choice', hybridVisualLogprobs: strategy === 'hybrid-logprobs',
  };
}

export function resolveSingleOperationalExecution(configuration: OperationalConfiguration, catalogues: OperationalCatalogues = {}, workload?: CorrectionWorkload, candidate = configuration.adopted.at(-1), personal = false): CorrectionExecutionSnapshot {
  const validatedWorkload = candidate?.profile.validatedWorkload;
  const disabledModel = candidate && (
    (configuration.decision?.enabled === false && ['decision', 'visual-decision'].includes(candidate.profile.strategy))
    || (configuration.diagram?.enabled === false && candidate.profile.roles.diagram?.model
      && candidate.profile.roles.diagram.model !== configuration.primary.model)
    || (configuration.decision?.enabled === false && candidate.profile.roles.decision?.model
      && candidate.profile.roles.decision.model !== (bindingFor('diagram', configuration.diagram)?.model ?? configuration.primary.model))
  );
  const saved = disabledModel || (workload && validatedWorkload && validatedWorkload !== workload) ? undefined : candidate;
  const stable = defaultProfile(configuration);
  const configured = bindings(configuration);
  // A standalone diagram only executes the diagram model. For the Radar's
  // same-model hybrid, bind both roles to that local model, not to the OCR server.
  const operationalGeneration = workload === 'diagram' && saved?.profile.validatedWorkload === 'diagram'
    ? configured.diagram : configured.generation;
  const hybridMethod = saved?.profile.strategy === 'hybrid-choice' || saved?.profile.strategy === 'hybrid-logprobs';
  const usesSameDiagramModel = hybridMethod && saved?.profile.roles.decision?.model === configured.diagram.model;
  const configuredDecision = usesSameDiagramModel ? configured.diagram
    : configured.decision ?? (hybridMethod ? configured.diagram : configured.generation);
  const capabilities = (binding: ModelBinding) => catalogueFor(configuration, catalogues, binding);
  const optionalDecision = configuration.decision?.enabled === true && configured.decision && workload !== 'diagram'
    && capabilities(configured.decision).includes('decision') ? configured.decision : undefined;
  const explicitDecision = personal && (saved?.profile.strategy === 'decision' || saved?.profile.strategy === 'visual-decision');
  if (explicitDecision && !configured.decision) throw new Error('Choisissez un modèle décisionnel dans les réglages IA.');
  if (personal && workload === 'diagram' && saved) {
    if (saved.profile.strategy === 'hybrid-logprobs' && saved.profile.parameters?.sharedContext)
      throw new Error('LogProbs ne peut pas utiliser le contexte mère partagé.');
    if (saved.profile.granularity === 'criterion' && (saved.profile.parameters?.sharedContext || saved.profile.strategy === 'hybrid-choice'))
      throw new Error('Choisissez une granularité automatique ou par sous-critère.');
  }
  const profile: ExecutionProfile = saved ? {
    ...saved.profile, roles: { ...stable.roles, generation: operationalGeneration,
      ...(saved.profile.roles.decision && { decision: configuredDecision }),
      ...(personal && hybridMethod && { decision: configured.diagram }),
      ...(explicitDecision && { decision: configured.decision }) },
  } : optionalDecision ? { ...stable, roles: { ...stable.roles, decision: optionalDecision }, strategy: 'decision' } : stable;
  if (saved) {
    const transport = saved.profile.validatedTransport;
    const connectionIds = new Set([operationalGeneration.connectionId,
      ...(validatedWorkload !== 'standard' ? [configured.diagram.connectionId] : []),
      ...(profile.roles.decision ? [profile.roles.decision.connectionId] : []),
    ]);
    if (validatedWorkload && [...connectionIds].some(connectionId =>
      !isPrivateInferenceEndpoint(operationalTransport(connectionFor(configuration, { connectionId, model: '' })).endpoint))) {
      throw new Error('Choisissez une adresse locale pour utiliser cette méthode. Aucun fournisseur cloud ne sera choisi automatiquement.');
    }
    if (transport && [...connectionIds].some(connectionId => {
      const connection = operationalTransport(connectionFor(configuration, { connectionId, model: '' }));
      return aiTransport(connection.apiCompatible, connection.endpoint) !== transport;
    })) throw new Error('Cette version requiert le protocole de connexion « ' + transport + ' ».');
    for (const role of ['generation', 'diagram', 'decision', 'transcription'] as const) {
      const expected = saved.profile.roles[role]?.model;
      if (expected && profile.roles[role]?.model !== expected)
        throw new Error(`Ce profil requiert le modèle « ${expected} ». Choisissez-le dans les paramètres de correction.`);
    }
  }
  const hybrid = profile.strategy === 'hybrid-choice' || profile.strategy === 'hybrid-logprobs';
  const decision = profile.strategy === 'decision' || profile.strategy === 'visual-decision';
  const personalText = personal && workload === 'standard' && profile.strategy === 'generative';
  const standardProfile: ExecutionProfile = hybrid || (workload === 'mixed' && profile.strategy === 'visual-decision') ? stable : {
    ...profile,
    required: profile.required.filter(capability => capability !== 'zoom' && capability !== 'shared-context'),
    parameters: { ...profile.parameters, criterionByCriterion: true, smartZoom: undefined, sharedContext: personalText ? profile.parameters?.sharedContext : undefined },
  };
  const diagramProfile = decision || personalText ? stable : { ...profile, ...(hybrid && !profile.roles.decision ?
    { roles: { ...profile.roles, decision: profile.roles.diagram } } : {}) };
  const standardBinding = standardProfile.roles.generation!;
  const diagramBinding = diagramProfile.roles.diagram!;
  const standardPlan = workload === 'diagram'
    ? { primary: { binding: diagramBinding } } : resolveExecutionPlan(standardProfile, false, capabilities);
  const diagramPlan = workload !== 'standard' ? resolveExecutionPlan(diagramProfile, true, capabilities) : undefined;
  if (diagramPlan && diagramProfile.parameters?.criterionByCriterion === false
    && (hybrid || diagramProfile.parameters.sharedContext)) {
    throw new Error('Ce profil de schéma requiert des appels par critère.');
  }

  const transcription = standardProfile.roles.transcription!;
  if (workload !== 'diagram' && standardProfile.strategy !== 'visual-decision' && !capabilities(transcription).includes('vision')) {
    throw new Error('Le modèle de lecture doit accepter les images.');
  }
  if ((diagramPlan && (diagramPlan.primary.binding.model !== diagramBinding.model
      || diagramPlan.primary.binding.connectionId !== diagramBinding.connectionId))
    || (diagramPlan && hybrid && !diagramPlan.fallback)) {
    throw new Error('Ce profil utilise une combinaison de modèles non prise en charge pour la correction.');
  }
  if (workload !== 'diagram') checkOperationalAddress(configuration.primary);
  if (diagramPlan) checkOperationalAddress(connectionFor(configuration, diagramBinding));
  if (standardPlan.primary.binding.connectionId !== standardBinding.connectionId) checkOperationalAddress(connectionFor(configuration, standardPlan.primary.binding));
  const standardSettings = settingsFor(configuration, standardProfile, standardPlan.primary.binding, transcription.model);
  if (personalText) {
    standardSettings.textCriteriaExecution = {
      concurrency: standardProfile.concurrency === 'auto' ? 1 : standardProfile.concurrency,
      sharedContext: standardProfile.parameters?.sharedContext === true,
    };
    standardSettings.sharedResponsesCorrection = undefined;
  }
  if (standardProfile.strategy === 'decision') {
    // Read images on the primary server and send only the transcription to System One.
    Object.assign(standardSettings, operationalTransport(connectionFor(configuration, standardBinding)), {
      decisionConnection: operationalTransport(connectionFor(configuration, standardPlan.primary.binding)),
    });
  }
  return {
    revision: saved?.revision ?? standardRevision,
    profile: structuredClone(profile),
    standard: standardSettings,
    diagram: settingsFor(configuration, diagramProfile, diagramBinding, diagramBinding.model),
  };
}

/** Scope historical versions using evidence only. Keep ambiguous history in its
 * original order and do not infer a category from a role or connection name. */
export function migrateMethodAssignments(configuration: OperationalConfiguration): OperationalConfiguration {
  const assignments: MethodAssignments = { ...configuration.assignments };
  for (const category of correctionWorkloads) {
    if (assignments[category] !== undefined) continue;
    const history = configuration.adopted.filter(item => item.profile.validatedWorkload === category);
    if (history.length) assignments[category] = history;
  }
  return Object.keys(assignments).length ? { ...configuration, assignments } : configuration;
}

export type PublicationAvailability = ReadonlyMap<string, boolean>;
export function assignedMethod(configuration: OperationalConfiguration, category: CorrectionWorkload) {
  if (configuration.standardOverrides?.[category]) return undefined;
  const history = migrateMethodAssignments(configuration).assignments?.[category];
  if (history) return history.at(-1);
  const legacy = configuration.adopted.at(-1);
  return legacy?.profile.validatedWorkload === undefined ? legacy : undefined;
}

export function resolveOperationalExecution(
  configuration: OperationalConfiguration, catalogues: OperationalCatalogues = {}, workload?: CorrectionWorkload,
  available?: PublicationAvailability,
): CorrectionExecutionSnapshot {
  if (!workload) return resolveSingleOperationalExecution(configuration, catalogues);
  const clean = { ...configuration, adopted: [] };
  const pick = (category: CorrectionWorkload, publication = assignedMethod(configuration, category)) => {
    const manual = category === 'mixed' ? undefined : personalCandidate(category, configuration.personalMethods?.[category]);
    const candidate = manual ?? publication;
    const availability = manual || !candidate?.profile.validatedWorkload || !available ? true : available.get(candidate.revision);
    const resolve = (p?: PublishedMethod) => {
      const run = resolveSingleOperationalExecution(clean, catalogues, category, p, Boolean(p && manual));
      if (p && run.revision !== p.revision) throw new Error('Un modèle nécessaire à cette méthode est désactivé.');
      if (p && workload === 'mixed' && run.standard.correctionMethod === 'visual-decision') {
        throw new Error('La décision directe sur image ne peut pas se substituer à la partie texte d’un devoir mixte.');
      }
      return run;
    };
    const {value, selected, fallback} = selectOperationalMethod(candidate, availability, resolve);
    if (fallback && candidate?.profile.validatedWorkload) {
      const routes = category === 'diagram' ? [value.diagram] : category === 'standard' ? [value.standard] : [value.standard, value.diagram];
      if (routes.some(route => !isPrivateInferenceEndpoint(route.endpoint)
        || (route.decisionConnection && !isPrivateInferenceEndpoint(route.decisionConnection.endpoint)))) {
        throw new Error(fallback.reason + ' Aucun repli automatique vers une connexion non locale.');
      }
    }
    const identity: OperationalSelection = {
      revision: value.revision, profile: value.profile, label: selected?.label, promotedAt: selected?.promotedAt,
      ...(manual && selected && { source: 'personal' as const }),
      ...(fallback && { fallback }),
    };
    return { value, identity };
  };

  if (workload === 'mixed') {
    // An unscoped legacy choice is not evidence that a mixed method was tested.
    const mixedCandidate = assignedMethod(configuration, 'mixed');
    const mixedIdentity = mixedCandidate?.profile.validatedWorkload === 'mixed' ? pick('mixed', mixedCandidate) : undefined;
    if (mixedIdentity && !mixedIdentity.identity.fallback) {
      return { ...mixedIdentity.value, methods: { workload, mixed: mixedIdentity.identity } };
    }
    const standard = pick('standard');
    const diagram = pick('diagram');
    return {
      ...standard.value, diagram: diagram.value.diagram,
      methods: { workload, standard: standard.identity, diagram: diagram.identity, mixed: mixedIdentity?.identity },
    };
  }
  const picked = pick(workload);
  return { ...picked.value, methods: { workload, [workload]: picked.identity } };
}

export function operationalAiConfiguration(settings: OperationalInferenceSettings): AiModelConfiguration {
  return {
    ...defaultAiModelConfiguration, ...settings, diagnosticStrategy: 'single',
    apiKey: settings.apiKey ?? '', analysisModel: settings.analysisModel ?? '', visionModel: settings.visionModel ?? '',
    analysisThinking: settings.thinking === true,
    analysisReasoningEffort: settings.thinkingLevel === 'on' || settings.thinkingLevel === 'low'
      || settings.thinkingLevel === 'medium' || settings.thinkingLevel === 'high' ? settings.thinkingLevel : undefined,
    correctionMethod: settings.correctionMethod ?? 'generative',
  };
}

export function describeExecution(snapshot: CorrectionExecutionSnapshot, diagramFallbacks?: readonly string[]) {
  const { standard, diagram, ...identity } = snapshot;
  const redact = ({ apiKey: _token, decisionConnection, ...settings }: OperationalInferenceSettings) => {
    if (!decisionConnection) return settings;
    const { apiKey: _decisionToken, ...connection } = decisionConnection;
    return { ...settings, decisionConnection: connection };
  };
  return { ...identity, standard: redact(standard), diagram: redact(diagram),
    ...(diagramFallbacks?.length && { diagramFallbacks: [...diagramFallbacks] }) };
}

/** Only an explicitly adopted diagram strategy changes how mixed graphical criteria are evaluated. */
export function hasAdoptedDiagramStrategy(snapshot: CorrectionExecutionSnapshot | undefined): boolean {
  const selection = snapshot?.methods?.diagram ?? (snapshot?.methods?.mixed?.fallback ? undefined : snapshot?.methods?.mixed);
  if (snapshot?.methods && !selection) return false;
  const revision = selection?.revision ?? snapshot?.revision;
  const strategy = selection?.profile.strategy ?? snapshot?.profile.strategy;
  return Boolean(revision && revision !== standardRevision && strategy !== 'decision' && strategy !== 'visual-decision');
}
