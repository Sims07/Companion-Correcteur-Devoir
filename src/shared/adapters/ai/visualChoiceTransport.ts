import { currentFetch } from './currentFetch.ts';
import { localLogprobEndpoint } from '../../domain/hybridVisualLogprobs.ts';
import { isTokenCount, responsesReasoning, type ResponsesPayload } from '../../domain/responsesOutput.ts';
import { logprobQuestion, visualChoicePromptPrefix } from '../../domain/visualLogprobDecision.ts';
import { annotateNetworkRequest } from '../../ports/networkRequestMetadata.ts';
import type { VisualChoiceMeasurement, VisualChoiceProbe } from '../../ports/visualChoiceProbe.ts';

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

export const probeVisualChoice: VisualChoiceProbe = async (settings, images, target, context, signal) => {
  const endpoint = localLogprobEndpoint(settings);
  if (!endpoint) throw new Error('Une route Responses locale est requise pour la décision visuelle.');
  if (!images.length || images.some(image => !/^image\/(?:jpeg|png|webp)$/.test(image.mimeType) || !image.base64))
    throw new Error('Image raster préparée requise.');
  signal.throwIfAborted();
  const response = await currentFetch(endpoint, annotateNetworkRequest({
    method: 'POST', signal, redirect: 'error', credentials: 'omit',
    headers: { 'Content-Type': 'application/json', ...(settings.apiKey ? { Authorization: 'Bearer ' + settings.apiKey } : {}) },
    body: JSON.stringify({
      model: settings.analysisModel, stream: false, store: false, max_output_tokens: 1,
      temperature: settings.analysisTemperature, top_p: settings.analysisTopP, top_k: settings.analysisTopK,
      ...(!settings.omitReasoningParameter ? { reasoning: { effort: 'none' } } : {}),
      input: [{ role: 'user', content: [
        ...(settings.multimodalPrefixMode ? [{ type: 'input_text', text: visualChoicePromptPrefix(context) }] : []),
        ...images.map(image => ({ type: 'input_image', image_url: 'data:' + image.mimeType + ';base64,' + image.base64 })),
        { type: 'input_text', text: logprobQuestion(target, context, Boolean(settings.multimodalPrefixMode)) },
      ] }],
    }),
  }, 'Correction hybride · décision visuelle sans logprobs', target.key));
  if (!response.ok) {
    void response.body?.cancel().catch(() => {});
    return { letter: null };
  }
  const raw: unknown = await response.json();
  signal.throwIfAborted();
  return decodeVisualChoice(raw);
};
