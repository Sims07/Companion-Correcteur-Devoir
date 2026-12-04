import type { AiCallKind, ScheduleAiCall } from '../domain/aiCallScheduling.ts';
import type { ResponsesRoundMetrics, SharedResponsesRole } from '../domain/sharedResponsesContext.ts';
import type { AdaptiveInspection } from '../domain/adaptiveDiagramZoom.ts';
import type { ImageInput } from '../domain/imageInput.ts';
import type { ZoomRegion, ZoomEvidence } from '../domain/zoomRegion.ts';

export interface DiagramTurn {
  model: string;
  store?: boolean;
  multimodalPrefix?: string;
  messages: { content: string; images?: string[] }[];
  think: boolean | string;
  omitReasoningParameter?: boolean;
  contextLength?: number;
  options: { num_predict?: number; temperature?: number; top_p?: number; top_k?: number };
  format?: unknown;
}

export interface ZoomDiagramTurn {
  model: string;
  schedule?: ScheduleAiCall;
  scheduledKind?: AiCallKind;
  scheduledAttempt?: number;
  contextRole?: SharedResponsesRole;
  onRound?: (round: ResponsesRoundMetrics) => void;
  onVisualConclusion?: (outcome: { rejected: number; noCropAfterInspection: boolean }) => void;
  store?: boolean;
  multimodalPrefix?: string;
  stream?: boolean;
  traceResponses?: boolean;
  criterionLabel?: string;
  zoomBudget?: number;
  messages: { content: string; images?: string[] }[];
  think: boolean | string;
  omitReasoningParameter?: boolean;
  roundKind?: ResponsesRoundMetrics['kind'];
  options: { num_predict?: number; temperature?: number; top_p?: number; top_k?: number };
  format?: unknown;
}
export interface ZoomTrace { criterion: string; region: ZoomRegion; cropWidth: number; cropHeight: number; status: 'inspected' | 'rejected'; }
export interface ZoomConversation { adaptive?: AdaptiveInspection; responseId?: string; inspectedResponseId?: string; zoomHistory?: ZoomTrace[]; zoomAttempts?: Record<string, number>; zoomRejections?: Record<string, number> }

export type SendDiagramTurn = (endpoint: string, apiKey: string, conversation: { responseId?: string },
  turn: DiagramTurn, init: RequestInit, fetchImpl: typeof fetch, preview: (payload: unknown) => void) => Promise<Response>;

export type SendZoomDiagramTurn = (endpoint: string, apiKey: string, conversation: ZoomConversation, turn: ZoomDiagramTurn,
  originalImages: readonly ImageInput[], init: RequestInit, fetchImpl: typeof fetch, preview: (metadata: unknown) => void,
  onCrop?: (evidence: ZoomEvidence) => void, enableZoom?: boolean) => Promise<Response>;
