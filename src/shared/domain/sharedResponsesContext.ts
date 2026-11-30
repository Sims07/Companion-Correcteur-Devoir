import { aiTransport, supportsLocalSystemOne } from './lmStudioTransport.ts';

export function supportsSharedResponsesContext(config: { apiCompatible?: boolean; endpoint?: string }) {
  return config.apiCompatible === true && aiTransport(true, config.endpoint ?? '') === 'lmstudio-responses'
    && supportsLocalSystemOne(config);
}

export interface SharedResponsesParent {
  responseId: string;
  endpoint: string;
  model: string;
}

export type SharedResponsesRole = 'parent' | 'child' | 'continuation' | 'independent' | 'readiness';

export interface ResponsesRoundMetrics {
  role: SharedResponsesRole;
  kind?: 'decision' | 'generation' | 'repair';
  originalImages: number;
  crops: number;
  requestBodyBytes: number;
  elapsedMs: number;
  /** Start time on the client’s monotonic clock, for campaign-relative traces. */
  startedAt?: number;
  targetIndex?: number;
  attempt?: number;
  status?: number;
  ttftMs?: number;
  promptEvaluationMs?: number;
  promptTokens?: number;
  cachedPromptTokens?: number;
  generatedTokens?: number;
  error?: string;
}

export class SharedResponsesContextLost extends Error {}

export function rejectedResponsesContext(detail: string): boolean {
  return /previous_response_id|(?:response|conversation).*(?:not found|expired|invalid|unknown)|(?:unknown|invalid).*(?:response|conversation)/i.test(detail);
}
