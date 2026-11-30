import { prepareVisionPages } from '../../shared/adapters/image/resizeVisionImage.ts';
import type { ImageInput } from '../../shared/domain/imageInput.ts';
import { diagramSubcriterionPlan, getRubricSubcriteria, gradeDiagramImages, createHybridDiagramShortcut, type Rubric, type GradingProposal, type GradingProvider, type OllamaSettings, type DiagramImageGradingInput } from '../../correction/api/index.ts';
import { canUseHybridVisualLogprobs } from '../../shared/domain/hybridVisualLogprobs.ts';
import type { VisualLogprobProbe } from '../../shared/ports/visualLogprobProbe.ts';
import type { LogprobRadarMethod, LogprobRadarTrace } from '../domain/logprobRadar.ts';

export async function evaluateLogprobRadar(method: LogprobRadarMethod, settings: OllamaSettings,
  provider: GradingProvider, input: DiagramImageGradingInput, probe: VisualLogprobProbe | undefined,
  trace: LogprobRadarTrace): Promise<GradingProposal | undefined> {
  if (!probe || !canUseHybridVisualLogprobs(settings, method === 'direct-image-hybrid-zoom')) throw new Error('Logprobs Responses local indisponibles.');
  const signal = input.signal ?? new AbortController().signal;
  const tracked: VisualLogprobProbe = async (config, images, target, context, activeSignal) => {
    trace.probes++;
    try {
      const result = await probe(config, images, target, context, activeSignal);
      trace.decisions[target.key] = result;
      if (result.status === 'unavailable') trace.unavailable = true;
      return result;
    } catch (cause) {
      if (!activeSignal.aborted) trace.unavailable = true;
      throw cause;
    }
  };
  if (method === 'direct-image-logprobs') {
    const images = settings.multimodalPrefixMode ? await prepareVisionPages(input.images, signal) : input.images;
    await evaluateClosedChoices(input.rubric, images, input.question, settings, signal, tracked, input.onCriterion);
    if (trace.unavailable) throw new Error('Logprobs indisponibles pour ce modèle.');
    return undefined;
  }
  const shortcut = createHybridDiagramShortcut({ ...settings, hybridVisualLogprobs: true }, input.images, input.question, tracked)!;
  const fastTargets: string[] | undefined = input.execution?.granularity === 'subcriterion' ? [] : undefined;
  if (fastTargets) {
    trace.fastTargets = fastTargets;
    trace.totalCriteria = diagramSubcriterionPlan(input.rubric).length;
  }
  const proposal = await gradeDiagramImages(provider, input, true, undefined, method === 'direct-image-hybrid-zoom',
    async (criterion, activeSignal, onActivity, sourceCriterionId = criterion.id, preparePages, shared, schedule) => {
      const result = await shortcut(criterion, activeSignal, onActivity, sourceCriterionId, preparePages, shared, schedule);
      if (result) {
        trace.fastCriteria.push(criterion.id);
        fastTargets?.push(...getRubricSubcriteria(criterion).map(sub => sourceCriterionId + '::' + sub.id));
      }
      return result;
    });
  if (trace.unavailable || trace.probes === 0) throw new Error('Méthode hybride non mesurable : logprobs indisponibles.');
  return proposal;
}
async function evaluateClosedChoices(rubric: Rubric, images: ImageInput[], question: string, settings: OllamaSettings,
  signal: AbortSignal, probe: VisualLogprobProbe, progress?: DiagramImageGradingInput['onCriterion']) {
  const config = { endpoint: settings.endpoint, apiCompatible: true, apiKey: settings.apiKey ?? '',
    analysisModel: settings.analysisModel!, correctionMethod: 'generative' as const, omitReasoningParameter: settings.omitReasoningParameter, multimodalPrefixMode: settings.multimodalPrefixMode };
  for (const [index, criterion] of rubric.criteria.entries()) {
    signal.throwIfAborted();
    await progress?.(index, criterion.title);
    for (const sub of getRubricSubcriteria(criterion)) {
      signal.throwIfAborted();
      const result = await probe(config, images, {
        key: criterion.id + '::' + sub.id, criterionTitle: criterion.title,
        criterionDescription: [criterion.description, ...(criterion.scientificExpectations ?? [])].join('\n'),
        title: sub.title, description: [sub.description, ...(sub.scientificExpectations ?? [])].join('\n'),
      }, question, signal);
      signal.throwIfAborted();
      if (result.status === 'unavailable') throw new Error('Logprobs indisponibles pour ce modèle.');
    }
  }
}
