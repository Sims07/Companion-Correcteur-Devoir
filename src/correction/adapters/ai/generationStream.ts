import { ServerSentEvents } from '../../../shared/domain/serverSentEvents.ts';

export interface GenerationEvent {
  message?: { content?: string; thinking?: string };
  error?: string;
  done?: boolean;
  done_reason?: string;
  provider_status?: string;
  tokens_per_second?: number;
  prompt_eval_count?: number;
  prompt_eval_cached_count?: number;
  eval_count?: number;
  total_duration?: number;
  load_duration?: number;
  prompt_eval_duration?: number;
  eval_duration?: number;
  /** Usage shape exposed by OpenAI-compatible streaming proxies, when enabled. */
  usage?: { prompt_tokens?: number; prompt_tokens_details?: { cached_tokens?: number }; completion_tokens?: number; total_tokens?: number };
}

interface GenerationStreamResult {
  content: string;
  providerDurationMs?: number;
  promptTokens?: number;
  cachedPromptTokens?: number;
  generatedTokens?: number;
  totalTokens?: number;
  promptEvaluationMs?: number;
  generationMs?: number;
  loadMs?: number;
  tokensPerSecond?: number;
  doneReason?: string;
  completed: boolean;
  providerStatus?: string;
  thinkingPresent: boolean;
  suspiciousStop: boolean;
}

function nanosecondsToMilliseconds(value: number | undefined): number | undefined {
  return value === undefined || !Number.isFinite(value) ? undefined : Math.round(value / 1_000_000 * 100) / 100;
}

export function hasTranscriptionDrift(content: string): boolean {
  if (/(?:\r?\n){4}$/.test(content)) return true;

  // Vision models often repeat the same OCR line with one or more blank lines
  // between occurrences. Ignore blank lines when inspecting the trailing run.
  const nonEmptyLines = content
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const last = nonEmptyLines.at(-1);
  if (!last) return false;

  let repeats = 0;
  for (let index = nonEmptyLines.length - 2; index >= 0 && nonEmptyLines[index] === last; index -= 1) {
    repeats += 1;
  }
  return repeats >= 2;
}

function completionDelta(data: string): GenerationEvent | undefined {
  type Delta = { content?: string | Array<{ type?: string; text?: string }>; reasoning?: string; reasoning_content?: string };
  let event: { choices?: Array<{ delta?: Delta; finish_reason?: string }>; usage?: GenerationEvent['usage']; error?: unknown };
  try { event = JSON.parse(data); } catch { return; }
  if (event?.error) throw new Error('Le fournisseur signale une erreur pendant la génération.');
  const choice = event?.choices?.[0];
  const delta = choice?.delta;
  const value = delta?.content;
  const content = typeof value === 'string' ? value : Array.isArray(value)
    ? value.filter(part => part?.type === 'text' && typeof part.text === 'string').map(part => part.text).join('') : '';
  return {
    message: { content, thinking: delta?.reasoning_content || delta?.reasoning ? '[raisonnement interne]' : undefined },
    ...(choice?.finish_reason ? { done: true, done_reason: choice.finish_reason } : {}),
    ...(event?.usage ? { usage: event.usage } : {}),
  };
}

export async function readGenerationStream(response: Response, onChunk?: (chunk: string) => boolean | void, protocol: 'ndjson' | 'sse' = 'ndjson'): Promise<GenerationStreamResult> {
  if (!response.body) throw new Error('Le fournisseur n’a pas fourni de flux de réponse lisible.');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';
  let thinkingPresent = false;
  let suspiciousStop = false;
  let finalEvent: GenerationEvent | undefined;
  const consume = (event: GenerationEvent) => {
    if (event.error) throw new Error('Le serveur IA signale une erreur pendant la génération.');
    const chunk = event.message?.content ?? '';
    if (event.message?.thinking?.trim()) thinkingPresent = true;
    if (chunk) {
      content += chunk;
      if (onChunk?.(chunk) === true) suspiciousStop = true;
    }
    if (event.done || event.done_reason !== undefined || event.prompt_eval_count !== undefined || event.eval_count !== undefined || event.usage !== undefined) {
      // Keep usage if a compatible endpoint emits it separately from the final done event.
      finalEvent = {
        ...finalEvent,
        ...event,
        prompt_eval_count: event.prompt_eval_count ?? finalEvent?.prompt_eval_count,
        prompt_eval_cached_count: event.prompt_eval_cached_count ?? finalEvent?.prompt_eval_cached_count,
        eval_count: event.eval_count ?? finalEvent?.eval_count,
        usage: event.usage ?? finalEvent?.usage,
        eval_duration: event.eval_duration ?? finalEvent?.eval_duration,
        total_duration: event.total_duration ?? finalEvent?.total_duration,
        done_reason: event.done_reason ?? finalEvent?.done_reason,
        prompt_eval_duration: event.prompt_eval_duration ?? finalEvent?.prompt_eval_duration,
        load_duration: event.load_duration ?? finalEvent?.load_duration,
      };
    }
  };
  const consumeLine = (line: string) => {
    if (line.trim()) consume(JSON.parse(line) as GenerationEvent);
  };
  const events = protocol === 'sse' ? new ServerSentEvents(data => {
    if (suspiciousStop) return;
    const event = completionDelta(data);
    if (event) consume(event);
  }, () => { throw new Error('Événement de génération trop volumineux.'); }, () => consume({ done: true })) : undefined;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (events) {
        events.append(decoder.decode(value, { stream: true }));
        if (suspiciousStop) {
          await reader.cancel('Dérive de transcription détectée côté client.');
          break;
        }
        continue;
      }
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        consumeLine(line);
        if (suspiciousStop) {
          await reader.cancel('Dérive de transcription détectée côté client.');
          break;
        }
      }
      if (suspiciousStop) break;
    }
    if (!suspiciousStop && events) {
      events.append(decoder.decode());
      events.finish();
    } else if (!suspiciousStop) {
      buffer += decoder.decode();
      consumeLine(buffer);
    }
  } catch (error) {
    // A parse error or a throwing observer must also stop the underlying generation.
    // Preserve the original error even if the remote stream has already closed.
    void reader.cancel().catch(() => undefined);
    throw error;
  } finally { reader.releaseLock(); }
  const promptTokens = typeof finalEvent?.prompt_eval_count === 'number'
    ? finalEvent.prompt_eval_count
    : typeof finalEvent?.usage?.prompt_tokens === 'number' ? finalEvent.usage.prompt_tokens : undefined;
  const reportedCache = finalEvent?.prompt_eval_cached_count ?? finalEvent?.usage?.prompt_tokens_details?.cached_tokens;
  const cachedPromptTokens = typeof reportedCache === 'number' && Number.isSafeInteger(reportedCache) && reportedCache >= 0
    ? reportedCache : undefined;
  const generatedTokens = typeof finalEvent?.eval_count === 'number'
    ? finalEvent.eval_count
    : typeof finalEvent?.usage?.completion_tokens === 'number' ? finalEvent.usage.completion_tokens : undefined;
  const reportedTotalTokens = typeof finalEvent?.usage?.total_tokens === 'number' ? finalEvent.usage.total_tokens : undefined;
  const generationDurationNs = typeof finalEvent?.eval_duration === 'number' ? finalEvent.eval_duration : undefined;
  const generationMs = nanosecondsToMilliseconds(generationDurationNs);
  return {
    content,
    thinkingPresent,
    suspiciousStop,
    completed: finalEvent?.done === true,
    ...(finalEvent?.provider_status ? { providerStatus: finalEvent.provider_status } : {}),
    ...(finalEvent?.done_reason ? { doneReason: finalEvent.done_reason } : {}),
    ...(promptTokens !== undefined ? { promptTokens } : {}),
    ...(cachedPromptTokens !== undefined ? { cachedPromptTokens } : {}),
    ...(generatedTokens !== undefined ? { generatedTokens } : {}),
    ...(reportedTotalTokens !== undefined ? { totalTokens: reportedTotalTokens } : promptTokens !== undefined && generatedTokens !== undefined ? { totalTokens: promptTokens + generatedTokens } : {}),
    ...(typeof finalEvent?.prompt_eval_duration === 'number' ? { promptEvaluationMs: nanosecondsToMilliseconds(finalEvent.prompt_eval_duration) } : {}),
    ...(generationMs !== undefined ? { generationMs } : {}),
    ...(typeof finalEvent?.total_duration === 'number' && finalEvent.total_duration >= 0 && Number.isFinite(finalEvent.total_duration)
      ? { providerDurationMs: nanosecondsToMilliseconds(finalEvent.total_duration) } : {}),
    ...(typeof finalEvent?.load_duration === 'number' ? { loadMs: nanosecondsToMilliseconds(finalEvent.load_duration) } : {}),
    ...(typeof finalEvent?.tokens_per_second === 'number' ? { tokensPerSecond: finalEvent.tokens_per_second } : {}),
    ...(generatedTokens !== undefined && generationDurationNs !== undefined && generationDurationNs > 0
      ? { tokensPerSecond: Math.round(generatedTokens / (generationDurationNs / 1_000_000_000) * 100) / 100 }
      : {}),
  };
}

export function cleanTranscription(raw: string): string {
  return raw.replace(/(?:\r?\n){2,}\s*$/g, '').trimEnd();
}
