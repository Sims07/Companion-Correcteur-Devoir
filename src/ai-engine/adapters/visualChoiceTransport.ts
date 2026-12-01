import { rejectedResponsesContext, SharedResponsesContextLost, type ResponsesRoundMetrics } from '../domain/sharedResponsesContext.ts';
import { currentFetch } from '../../shared/adapters/ai/currentFetch.ts';
import { localLogprobEndpoint } from '../domain/hybridVisualLogprobs.ts';
import { isTokenCount, responsesReasoning, type ResponsesPayload } from '../../shared/domain/responsesOutput.ts';
import { logprobQuestion, visualChoiceInstructions, visualChoicePromptPrefix } from '../domain/visualLogprobDecision.ts';
import { annotateNetworkRequest } from '../../shared/ports/networkRequestMetadata.ts';
import type { VisualChoiceMeasurement, VisualChoiceProbe } from '../ports/visualChoiceProbe.ts';

export function decodeVisualChoice(raw: unknown): VisualChoiceMeasurement {
  if (!raw || typeof raw !== 'object') return { letter: null };
  const payload = raw as ResponsesPayload;
  const usage = payload.usage;
  const metrics = {
    ...(isTokenCount(usage?.input_tokens) ? { inputTokens: usage.input_tokens } : {}),
    ...(isTokenCount(usage?.output_tokens) ? { outputTokens: usage.output_tokens } : {}),
    ...(isTokenCount(usage?.input_tokens_details?.cached_tokens) ? { cachedTokens: usage.input_tokens_details.cached_tokens } : {}),
  };
  const invalid = { ...metrics, letter: null };
  if (payload.status !== 'completed' &&
    !(payload.status === 'incomplete' && payload.incomplete_details?.reason === 'max_output_tokens')) return invalid;
  if (Array.isArray(payload.output) === false && payload.output !== undefined) return invalid;
  const items = payload.output ?? [];
  if (items.some(item => !item || (item.type !== 'message' && item.type !== 'reasoning'))) return invalid;
  if (items.some(item => 'content' in item && item.content !== undefined && !Array.isArray(item.content)
    || item.type === 'reasoning' && item.summary !== undefined && !Array.isArray(item.summary))) return invalid;
  if ((usage?.output_tokens_details?.reasoning_tokens ?? 0) > 0 || (usage?.output_tokens ?? 0) > 1 ||
    responsesReasoning(payload).trim()) return invalid;
  const parts = items.flatMap(item => item.type === 'message' ? item.content ?? [] : []);
  if (parts.length > 1 || parts.length === 1 && parts[0]?.type !== 'output_text') return invalid;
  const value = parts.length ? parts[0]?.text : payload.output_text;
  const letter = typeof value === 'string' ? value.trim() : '';
  if (typeof payload.output_text === 'string' && payload.output_text.trim() && payload.output_text.trim() !== letter) return invalid;
  return { ...metrics, letter: letter === 'A' || letter === 'B' || letter === 'C' || letter === 'D' ? letter : null };
}

export const probeVisualChoice: VisualChoiceProbe = async (settings, images, target, context, signal, shared) => {
  const endpoint = localLogprobEndpoint(settings);
  if (!endpoint) throw new Error('Une route Responses locale est requise pour la décision visuelle.');
  const model = settings.analysisModel?.trim();
  const parent = shared?.parent;
  if (parent && (parent.endpoint !== endpoint || parent.model !== model || images.length))
    throw new Error('Le contexte mère décisionnel doit correspondre au modèle et à la route Responses.');
  if (!parent && (!images.length || images.some(image => !/^image\/(?:jpeg|png|webp)$/.test(image.mimeType) || !image.base64)))
    throw new Error('Image raster préparée requise.');
  signal.throwIfAborted();
  const stablePrefix = Boolean(settings.multimodalPrefixMode);
  const body = JSON.stringify({
    model, stream: false, store: false, max_output_tokens: 1,
    ...(parent ? { previous_response_id: parent.responseId } : {}),
    temperature: settings.analysisTemperature, top_p: settings.analysisTopP, top_k: settings.analysisTopK,
    ...(!settings.omitReasoningParameter ? { reasoning: { effort: 'none' } } : {}),
    input: [{ role: 'user', content: [
      ...(stablePrefix && !parent ? [{ type: 'input_text', text: visualChoicePromptPrefix(context) }] : []),
      ...images.map(image => ({ type: 'input_image', image_url: 'data:' + image.mimeType + ';base64,' + image.base64 })),
      { type: 'input_text', text: (parent ? visualChoiceInstructions + '\n' : '') + logprobQuestion(target, context, stablePrefix || Boolean(parent)) },
    ] }],
  });
  const started = performance.now();
  const round: ResponsesRoundMetrics = {
    role: parent ? 'child' : 'independent', kind: 'decision', originalImages: images.length, crops: 0,
    requestBodyBytes: new TextEncoder().encode(body).length, elapsedMs: 0, startedAt: started,
  };
  try {
    const response = await currentFetch(endpoint, annotateNetworkRequest({
      method: 'POST', signal: shared ? AbortSignal.any([signal, AbortSignal.timeout(120_000)]) : signal,
      redirect: 'error', credentials: 'omit',
      headers: { 'Content-Type': 'application/json', ...(settings.apiKey ? { Authorization: 'Bearer ' + settings.apiKey } : {}) },
      body,
    }, 'Correction hybride · décision visuelle sans logprobs', target.key));
    round.status = response.status;
    if (!response.ok) {
      round.error = 'HTTP ' + response.status;
      if (parent && [400, 404, 410, 422].includes(response.status)) {
        const detail = await response.text().catch(() => '');
        if (response.status === 410 || rejectedResponsesContext(detail))
          throw new SharedResponsesContextLost('Contexte Responses décisionnel indisponible · HTTP ' + response.status);
      } else {
        void response.body?.cancel().catch(() => {});
      }
      return { letter: null, technicalFailure: true };
    }
    const raw: unknown = await response.json();
    signal.throwIfAborted();
    if (parent && raw && typeof raw === 'object' && 'error' in raw &&
      rejectedResponsesContext(JSON.stringify(raw.error) ?? '')) {
      throw new SharedResponsesContextLost('Contexte Responses décisionnel rejeté pendant la génération.');
    }
    const measurement = decodeVisualChoice(raw);
    round.promptTokens = measurement.inputTokens;
    round.generatedTokens = measurement.outputTokens;
    round.cachedPromptTokens = measurement.cachedTokens;
    return measurement;
  } catch (cause) {
    round.error = signal.aborted ? 'Annulé' : cause instanceof SharedResponsesContextLost ? 'Contexte Responses indisponible' : 'Échec du transport décisionnel';
    throw cause;
  } finally {
    round.elapsedMs = performance.now() - started;
    shared?.onRound?.(round);
  }
};
