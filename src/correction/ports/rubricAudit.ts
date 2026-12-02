import type { Rubric } from '../domain/rubric.ts';
import type { RubricAuditReport } from '../domain/rubricAudit.ts';

/** Live audit measurements from Ollama events, not synthetic progress. */
export type RubricAuditPhase = 'waiting' | 'thinking' | 'generating' | 'validating';
export interface RubricAuditLiveProgress {
  phase: RubricAuditPhase;
  thinkingCharacters: number;
  answerCharacters: number;
  chunksReceived: number;
  lastActivityAt?: number;
  /** Exact final Ollama counter, not an estimated token count. */
  generatedTokens?: number;
}

export interface RubricAuditSettings {
  endpoint: string;
  model: string;
  /** Honor the teacher's Thinking preference for this local generative analysis. */
  thinking?: boolean;
  signal?: AbortSignal;
  onStage?: (stage: RubricAuditPhase) => void;
  onProgress?: (progress: RubricAuditLiveProgress) => void;
}

export type RubricAuditor = (rubric: Rubric, settings: RubricAuditSettings) => Promise<RubricAuditReport>;
