import type { AiWave } from '../domain/aiCallScheduling.ts';
import type { GradingCallDiagnostic, GradingTargetDiagnostic } from '../domain/gradingDiagnostics.ts';
import type { ResponsesDiagnostics } from '../domain/responsesOutput.ts';
import type { SmartZoomRequestDiagnostics } from './networkRequestMetadata.ts';
import type { OllamaNativeTimings } from '../domain/ollamaTimings.ts';
import type { OpenAiTokenUsage } from '../domain/openAiCompletionStream.ts';

export type NetworkRequestState = 'pending' | 'success' | 'error';

export type NetworkRequestRecord = {
  id: string;
  method: string;
  url: string;
  intent: string;
  context: string;
  startedAt: string;
  /** Elapsed browser time, diagnostic only. */
  durationMs: number | null;
  /** Native model time, never inferred from browser elapsed time. */
  providerTimings?: OllamaNativeTimings | null;
  /** Usage from the final OpenAI-compatible event, when provided. */
  tokenUsage?: OpenAiTokenUsage;
  responsesDiagnostics?: ResponsesDiagnostics;
  generationBudget?: number;
  smartZoom?: SmartZoomRequestDiagnostics;
  gradingLink?: { targetId: string; callId: string };
  grading?: { target: GradingTargetDiagnostic; call?: GradingCallDiagnostic };
  normalizedBody?: string;
  /** This entry is available in this tab only and excluded from exports. */
  sessionOnly?: true;
  state: NetworkRequestState;
  status: number | null;
  statusText: string;
  requestHeaders: Record<string, string>;
  responseHeaders: Record<string, string>;
  requestBody: string;
  responseBody: string;
  /** Thinking fragments explicitly transmitted by Ollama or Chat Completions (not inferred). */
  thinkingBody?: string;
  /** Total received characters; the preview can be truncated. */
  thinkingCharacters?: number;
  /** Final response text, without thinking or SSE/NDJSON framing. */
  messageBody?: string;
  /** Total answer characters, independent of its bounded preview. */
  messageCharacters?: number;
  /** Original Chat Completions finish reason, when provided (e.g. stop/length). */
  finishReason?: string;
  error: string | null;
};

export interface NetworkInspection {
  capture?: { isEnabled(): boolean; setEnabled(enabled: boolean): boolean };
  loadNetworkHistory(): NetworkRequestRecord[];
  loadGradingHistory(): GradingTargetDiagnostic[];
  loadAiWaveHistory(): Array<AiWave & { correctionId: string; assignmentId?: string; copyId?: string }>;
  getNetworkInspectorStatus(): { storageWarning: string | null; storageBytes: number };
  clearNetworkHistory(): void;
  subscribe(listener: () => void): () => void;
}
