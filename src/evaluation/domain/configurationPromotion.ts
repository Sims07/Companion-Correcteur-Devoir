import { configuredMethod, isHybridMethod } from '../../shared/domain/aiConfigurationCompatibility.ts';
import { aiModelRoles, type AiModelProfile } from '../../shared/domain/aiModelProfiles.ts';
import { aiTransport } from '../../shared/domain/lmStudioTransport.ts';
import type { ExecutionProfile } from '../../ai-engine/api/profile.ts';
import type { Candidate } from './radarPromotion.ts';

export const configurationWorkloads = {
  standard: 'Biologie classique',
  diagram: 'Schémas scientifiques',
} as const;
export type ConfigurationWorkload = keyof typeof configurationWorkloads;

/** Project the saved configuration, not the editor, a benchmark, or its connection. */
export function configurationPromotion(source: AiModelProfile, category: ConfigurationWorkload): Candidate {
  const c = source.configuration;
  const strategy = configuredMethod(c);
  const hybrid = isHybridMethod(strategy);
  const diagram = category === 'diagram';
  const decision = strategy === 'decision' || strategy === 'visual-decision';
  const roles = aiModelRoles(c);
  const model = decision ? roles.decisionModel : roles.generativeModel;
  const split = c.criterionByCriterion !== false;
  const shared = c.sharedResponsesLab === true || c.sharedResponsesCorrection === true;
  const bind = (model: string) => ({ connectionId: 'primary', model });
  const reader = c.visionModel || roles.generativeModel;
  let incompatible: string | undefined;
  if (source.mode !== 'single' || (c.diagnosticStrategy && c.diagnosticStrategy !== 'single')) {
    incompatible = 'La comparaison de deux avis ou l’arbitrage ne sont pas exécutés dans Correction. Enregistrez une configuration avec un seul mode d’analyse.';
  } else if (!model.trim() || (!diagram && strategy !== 'visual-decision' && !reader.trim())) {
    incompatible = 'Renseignez les modèles nécessaires dans la configuration enregistrée.';
  } else if (diagram && decision) {
    incompatible = 'Choisissez Biologie classique pour cette stratégie décisionnelle.';
  } else if (!diagram && hybrid) {
    incompatible = 'L’hybride s’applique aux images de schémas scientifiques. Choisissez Schémas scientifiques.';
  } else if (!split && (diagram && (hybrid || shared) || !diagram && !decision)) {
    incompatible = 'Cette méthode requiert la correction par critère. Modifiez la configuration avant de la promouvoir.';
  } else if (diagram && shared && strategy === 'hybrid-logprobs') {
    incompatible = 'LogProbs ne peut pas utiliser le contexte mère partagé dans Correction.';
  } else if (diagram && (shared || strategy === 'hybrid-choice') && c.diagramGranularity === 'criterion') {
    incompatible = 'Cette méthode s’exécute par sous-critère. Choisissez « Par sous-critère » ou « Automatique » dans la configuration.';
  }
  const profile: ExecutionProfile = {
    version: 1, validatedTransport: aiTransport(c.apiCompatible, c.endpoint), validatedWorkload: category,
    roles: {
      ...(decision ? { decision: bind(model) } : { generation: bind(model) }),
      ...(diagram && { diagram: bind(model) }),
      ...(hybrid && { decision: bind(model) }),
      ...(!diagram && strategy !== 'visual-decision' && { transcription: bind(reader) }),
    },
    strategy,
    scheduling: diagram ? c.callScheduling ?? 'continuous' : 'continuous',
    concurrency: diagram ? c.criterionConcurrency ?? 1 : 1,
    granularity: diagram ? c.diagramGranularity ?? 'auto' : 'criterion',
    parameters: {
      thinking: c.analysisThinking,
      reasoningEffort: c.apiCompatible && c.analysisThinking ? c.analysisReasoningEffort : undefined,
      omitReasoningParameter: c.omitReasoningParameter,
      outputTokens: c.gradingOutputTokens, contextLength: c.contextLength,
      temperature: c.analysisTemperature, topP: c.analysisTopP, topK: c.analysisTopK,
      criterionByCriterion: decision ? true : split,
      detailedJustifications: c.detailedJustifications,
      ...(diagram ? {
        smartZoom: c.smartZoom, zoomBudget: c.smartZoomBudget, smartZoomCopyBudget: c.smartZoomCopyBudget,
        smartZoomRejections: c.smartZoomRejections, inspectionConcurrency: c.inspectionConcurrency,
        prefixMode: c.multimodalPrefixMode, sharedContext: shared,
        independentDiagramContext: c.independentDiagramContext, historicalZoom: c.historicalZoom,
        reviewDiagramFacts: c.reviewDiagramFacts,
      } : strategy === 'visual-decision' ? {} : {
        transcriptionTokenLimit: c.transcriptionTokenLimit, transcriptionPromptMode: c.transcriptionPromptMode,
        transcriptionRepeatPenalty: c.transcriptionRepeatPenalty, transcriptionPenaltyParameter: c.transcriptionPenaltyParameter,
        transcriptionFrequencyPenalty: c.transcriptionFrequencyPenalty,
      }),
    },
    required: [], fallback: hybrid ? 'generate-on-abstention' : 'none',
  };
  return {
    configurationId: source.id, campaign: '', method: source.name, date: source.updatedAt,
    model, category, score: null, runs: 0, errors: 0, warnings: [], profile, incompatible,
  };
}
