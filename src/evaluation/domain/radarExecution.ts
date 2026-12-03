import type { ExecutionProfile, ExecutionStrategy } from '../../ai-engine/api/profile.ts';
import { aiTransport } from '../../shared/domain/lmStudioTransport.ts';
import type { ModelEvaluationConfiguration } from './modelEvaluation.ts';

export const diagramStrategies: Readonly<Record<string,ExecutionStrategy>> = {
  'direct-image-batch': 'generative', 'direct-image-generative': 'generative', 'direct-image-generative-thinking': 'generative',
  'parallel-historical-zoom': 'generative', 'parallel-no-zoom': 'generative', 'parallel-adaptive-zoom': 'generative',
  'direct-image-hybrid': 'hybrid-logprobs', 'direct-image-hybrid-zoom': 'hybrid-logprobs',
  'direct-image-decision-hybrid-zoom': 'hybrid-choice',
};

/** Project only the measured stage, never the active editor, credentials, corpus or diagnostic traces. */
export function recordedProfile(c: ModelEvaluationConfiguration | undefined, diagramMethod?: string): ExecutionProfile | undefined {
  if (!c?.analysisModel || !c.endpoint || typeof c.apiCompatible !== 'boolean' || typeof c.thinking !== 'boolean'
    || typeof c.criterionByCriterion !== 'boolean') return;
  const strategy = diagramMethod ? diagramStrategies[diagramMethod] : c.correctionMethod;
  if (diagramMethod && strategy === 'generative' && diagramMethod.startsWith('direct-image-generative') && !c.criterionByCriterion) return;
  if (!strategy || (!diagramMethod && (!c.criterionByCriterion || strategy === 'visual-decision'))) return;
  const effort = c.thinkingLevel;
  if (effort && (!c.apiCompatible || !['on','low','medium','high'].includes(effort))) return;
  const binding = { connectionId: 'primary', model: c.analysisModel };
  const hybrid = strategy === 'hybrid-choice' || strategy === 'hybrid-logprobs';
  const inspect = diagramMethod?.startsWith('parallel-');
  const batch = diagramMethod === 'direct-image-batch';
  const shared = Boolean(diagramMethod && !batch && c.sharedResponsesCorrection && !inspect && strategy !== 'hybrid-logprobs');
  return {
    version: 1, validatedTransport: aiTransport(c.apiCompatible,c.endpoint), validatedWorkload: diagramMethod ? 'diagram' : 'standard',
    strategy, roles: { ...(strategy !== 'decision' && { generation: binding }), ...(diagramMethod && { diagram: binding }),
      ...((hybrid || strategy === 'decision') && { decision: binding }) },
    concurrency: batch ? 4 : diagramMethod ? c.parallelLevel ?? 1 : 1, scheduling: c.callScheduling ?? 'continuous',
    granularity: shared || inspect || strategy === 'hybrid-choice' ? 'subcriterion' : c.diagramGranularity ?? 'criterion',
    parameters: { thinking: c.thinking, reasoningEffort: effort as 'on'|'low'|'medium'|'high'|undefined,
      omitReasoningParameter: c.omitReasoningParameter, outputTokens: c.gradingOutputTokens, contextLength: c.contextLength,
      topK: c.analysisTopK, topP: c.analysisTopP, temperature: c.analysisTemperature, criterionByCriterion: Boolean(batch || inspect || hybrid || c.criterionByCriterion),
      detailedJustifications: c.detailedJustifications, ...(batch || inspect ? { independentDiagramContext: true, historicalZoom: diagramMethod === 'parallel-historical-zoom' } : {}),
      ...(diagramMethod && { smartZoom: c.smartZoom, zoomBudget: c.smartZoomBudget,
        ...((inspect || hybrid) && { smartZoomCopyBudget: c.smartZoomCopyBudget, smartZoomRejections: c.smartZoomRejections, inspectionConcurrency: c.inspectionConcurrency }),
        sharedContext: shared, prefixMode: c.multimodalPrefixMode }) },
    required: [], fallback: hybrid ? 'generate-on-abstention' : 'none',
  };
}
