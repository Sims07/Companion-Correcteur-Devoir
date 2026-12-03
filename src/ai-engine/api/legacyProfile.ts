import { aiModelRoles, type AiModelConfiguration } from '../../shared/domain/aiModelProfiles.ts';
import { configuredMethod, isHybridMethod } from '../../shared/domain/aiConfigurationCompatibility.ts';
import type { CriterionLevel } from '../domain/criterionConcurrency.ts';
import type { ExecutionProfile } from '../domain/executionProfile.ts';

/** Read-only projection. The owner resolves a measured automatic level for the current rubric. */
export function projectExecutionProfile(config: AiModelConfiguration, connectionId: string, automaticLevel: CriterionLevel, usage: 'correction' | 'laboratory'): ExecutionProfile {
  const { generativeModel, decisionModel } = aiModelRoles(config);
  const bind = (model: string) => ({ connectionId, model });
  const strategy = configuredMethod(config);
  // Historical visual probes ran on the active analysis model, even when a native
  // decision model was remembered for the next method switch.
  const activeDecision = isHybridMethod(strategy) ? config.analysisModel : decisionModel;
  return {
    version: 1, strategy,
    roles: {
      ...(generativeModel && { generation: bind(generativeModel) }),
      ...(activeDecision && { decision: bind(activeDecision) }),
      ...(config.visionModel && { transcription: bind(config.visionModel) }),
    },
    scheduling: config.callScheduling ?? 'continuous',
    concurrency: config.criterionConcurrency === 'auto' ? automaticLevel : config.criterionConcurrency ?? 1,
    granularity: config.diagramGranularity ?? 'auto',
    parameters: {
      criterionByCriterion: config.criterionByCriterion,
      thinking: config.analysisThinking, reasoningEffort: config.analysisReasoningEffort,
      omitReasoningParameter: config.omitReasoningParameter, contextLength: config.contextLength,
      outputTokens: config.gradingOutputTokens, temperature: config.analysisTemperature, topP: config.analysisTopP,
      topK: config.analysisTopK, smartZoom: config.smartZoom, zoomBudget: config.smartZoomBudget,
      smartZoomCopyBudget: config.smartZoomCopyBudget, smartZoomRejections: config.smartZoomRejections,
      detailedJustifications: config.detailedJustifications, inspectionConcurrency: config.inspectionConcurrency,
      prefixMode: config.multimodalPrefixMode,
      sharedContext: usage === 'correction' ? config.sharedResponsesCorrection : config.sharedResponsesLab,
    },
    required: [], fallback: isHybridMethod(strategy) ? 'generate-on-abstention' : 'none',
  };
}
