import { supportsSharedResponsesContext } from '../../shared/domain/sharedResponsesContext.ts';
import { resolveDiagramGranularity } from '../../shared/domain/criterionConcurrency.ts';
import { resolveCriterionLevel } from '../../shared/domain/concurrencyCalibration.ts';
import { createDecisionDiagramShortcut } from '../ports/decisionDiagramShortcut.ts';
import { createHybridDiagramShortcut } from '../ports/hybridDiagramShortcut.ts';
import type { AiModelConfiguration } from '../../shared/domain/aiModelProfiles.ts';
import type { GradingProposal } from '../domain/grading.ts';
import { validateRubric } from '../domain/rubric.ts';
import { gradeDiagramImages, type DiagramImageGradingInput } from '../ports/gradeDiagramImages.ts';
import type { CorrectionWorkspaceService } from './correctionWorkspaceService.ts';
export { isLoopbackDiagramEndpoint, directDiagramAssignmentIssue } from '../domain/directDiagramAssignment.ts';

export interface DirectScientificDiagramRequest extends DiagramImageGradingInput {
  configuration: AiModelConfiguration;
  onActivity?: () => void;
}

export async function correctScientificDiagramDirect(
  gateway: Pick<CorrectionWorkspaceService, 'checkReady' | 'createProvider' | 'probeVisualLogprobs' | 'probeVisualChoice'>,
  request: DirectScientificDiagramRequest,
): Promise<GradingProposal> {
  const { images, rubric, configuration, signal } = request;
  if (!images.length) throw new Error('Ajoutez une photo ou un PDF du schéma.');
  const validation = validateRubric(rubric);
  if (!validation.valid) throw new Error(validation.errors.join(' '));
  if (rubric.criteria.some((criterion) => criterion.analysisMode !== 'scientific-diagram')) {
    throw new Error('Ce parcours nécessite un barème composé de critères de schéma scientifique.');
  }
  if (configuration.correctionMethod !== 'generative') {
    throw new Error('Sélectionnez une configuration générative avec un modèle acceptant les images.');
  }
  if (!configuration.analysisModel.trim()) throw new Error('Choisissez un modèle génératif capable de lire les images.');
  if (!configuration.endpoint.trim()) throw new Error('Configurez un serveur IA.');
  if (signal?.aborted) throw new DOMException('Traitement interrompu.', 'AbortError');

  const settings = {
    endpoint: configuration.endpoint,
    apiCompatible: configuration.apiCompatible,
    apiKey: configuration.apiKey,
    visionModel: configuration.visionModel,
    analysisModel: configuration.analysisModel,
    gradingOutputTokens: configuration.gradingOutputTokens,
    analysisTemperature: configuration.analysisTemperature,
    analysisTopP: configuration.analysisTopP,
    analysisTopK: configuration.analysisTopK,
    thinking: configuration.analysisThinking,
    ...(configuration.apiCompatible && configuration.analysisThinking ? { thinkingLevel: configuration.analysisReasoningEffort } : {}),
    criterionByCriterion: configuration.criterionByCriterion || configuration.hybridVisualLogprobs === true || configuration.hybridVisualChoice === true,
    hybridVisualChoice: configuration.hybridVisualChoice,
    hybridVisualLogprobs: configuration.hybridVisualLogprobs,
    omitReasoningParameter: configuration.omitReasoningParameter,
    contextLength: configuration.contextLength,
    multimodalPrefixMode: configuration.multimodalPrefixMode,
    smartZoom: configuration.smartZoom,
    detailedJustifications: configuration.detailedJustifications,
    smartZoomBudget: configuration.smartZoomBudget,
    correctionMethod: 'generative' as const,
    diagnosticStrategy: 'single' as const,
  };
  const shortcut = configuration.hybridVisualChoice
    ? createDecisionDiagramShortcut(settings, images, request.question, gateway.probeVisualChoice?.bind(gateway))
    : createHybridDiagramShortcut(settings, images, request.question, gateway.probeVisualLogprobs?.bind(gateway));
  await gateway.checkReady({ ...settings, model: configuration.analysisModel }, ...(signal ? [signal] : []));
  if (signal?.aborted) throw new DOMException('Traitement interrompu.', 'AbortError');

  const createProvider = () => gateway.createProvider(settings);
  const level = resolveCriterionLevel(configuration, rubric.criteria.length);
  const localSharedDiagramContext = configuration.sharedResponsesCorrection === true && !configuration.hybridVisualLogprobs &&
    settings.criterionByCriterion && supportsSharedResponsesContext(settings);
  const granularity = configuration.hybridVisualChoice || localSharedDiagramContext ? 'subcriterion' : resolveDiagramGranularity(configuration.diagramGranularity, level, rubric.criteria.length);
  return gradeDiagramImages(createProvider(), { ...request, historicalZoom: configuration.historicalZoom,
    reviewDiagramFacts: configuration.reviewDiagramFacts ?? request.reviewDiagramFacts, callScheduling: configuration.callScheduling, localSharedDiagramContext, multimodalPrefixMode: configuration.multimodalPrefixMode, inspectionConcurrency: configuration.inspectionConcurrency, smartZoomCopyBudget: configuration.smartZoomCopyBudget, smartZoomRejections: configuration.smartZoomRejections, execution: { level, granularity, createProvider, ...(configuration.independentDiagramContext && { contextMode: 'independent' as const }) } }, settings.criterionByCriterion, request.onActivity, configuration.smartZoom === true, shortcut);
}
