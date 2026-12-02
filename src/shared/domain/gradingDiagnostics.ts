import type { AiWave } from './aiCallScheduling.ts';
import type { ModelJsonDiagnosticRepair, ModelJsonSyntax } from './modelJson.ts';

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

export type GradingDiagnosticEvent =
  | { type: 'wave'; correctionId: string; assignmentId?: string; copyId?: string; wave: AiWave }
  | { type: 'call'; call: GradingCallDiagnostic; normalized?: string }
  | { type: 'result'; target: GradingTarget; result: GradingResult; attempts: number };

