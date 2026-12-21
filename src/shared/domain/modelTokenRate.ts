import { isOpenAiResponsesRequest, isLmStudioChat, isOpenAiCompletionRequest, type OpenAiTokenUsage } from './openAiCompletionStream.ts';

/** Throughput includes network time and prompt processing. */
export function modelTokenRate(record: {
  state: string;
  url: string;
  durationMs: number | null;
  tokenUsage?: OpenAiTokenUsage | null;
}): { tokensPerSecond: number; completionTokens: number; promptTokens?: number; source: 'end-to-end' } | null {
  if (record.state !== 'success') return null;
  if (isOpenAiCompletionRequest(record.url) || isOpenAiResponsesRequest(record.url) || isLmStudioChat(record.url)) {
    const count = record.tokenUsage?.completionTokens;
    const durationMs = record.durationMs;
    if (count === undefined || !Number.isSafeInteger(count) || count <= 0 || durationMs === null || !Number.isFinite(durationMs) || durationMs <= 0) return null;
    // Includes prompt processing, network and generation; not native token decoding speed.
    return { tokensPerSecond: count * 1000 / durationMs, completionTokens: count,
      ...(record.tokenUsage?.promptTokens !== undefined ? { promptTokens: record.tokenUsage.promptTokens } : {}),
      source: 'end-to-end' };
  }
  return null;
}
