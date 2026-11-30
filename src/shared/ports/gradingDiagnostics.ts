import type { AiWave } from '../domain/aiCallScheduling.ts';
import type { ModelJsonDiagnosticRepair, ModelJsonSyntax } from '../domain/modelJson.ts';

export interface GradingTarget {
  correctionId: string;
  targetId: string;
  kind: 'copy' | 'criterion' | 'subcriterion';
  index?: number;
  total?: number;
}
export type GradingResult = 'pending' | 'validated' | 'review' | 'failed' | 'cancelled';
export type GradingBusinessValidation = 'pending' | 'valid' | 'invalid' | 'not-run';

export interface GradingCallDiagnostic {
  id: string;
  target: GradingTarget;
  attempt: number;
  purpose: 'grading' | 'repair' | 'retry';
  networkId?: string;
  syntax?: ModelJsonSyntax;
  repair?: ModelJsonDiagnosticRepair;
  position?: number;
  normalizationMs?: number;
  validation: GradingBusinessValidation;
  providerStatus?: string;
  finishReason?: string;
  durationMs?: number;
  promptTokens?: number;
  generatedTokens?: number;
}

export interface GradingTargetDiagnostic {
  target: GradingTarget;
  result: GradingResult;
  attempts: number;
  calls: GradingCallDiagnostic[];
}

type GradingDiagnosticEvent =
  | { type: 'wave'; correctionId: string; assignmentId?: string; copyId?: string; wave: AiWave }
  | { type: 'call'; call: GradingCallDiagnostic; normalized?: string }
  | { type: 'result'; target: GradingTarget; result: GradingResult; attempts: number };

const listeners = new Set<(event: GradingDiagnosticEvent) => void>();

export function subscribeGradingDiagnostics(listener: (event: GradingDiagnosticEvent) => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function publishGradingDiagnostic(event: GradingDiagnosticEvent) {
  for (const listener of listeners) {
    try { listener(event); } catch { /* Observability must never interrupt grading. */ }
  }
}

export function gradingTarget(correctionId: string, kind: GradingTarget['kind'], index?: number, total?: number): GradingTarget {
  return { correctionId, targetId: crypto.randomUUID(), kind, index, total };
}
