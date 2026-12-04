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

export type GradingCallFailure = 'generation' | 'syntax' | 'structure' | 'rubric' | 'transport' | 'provider' | 'engine';

export const gradingFailureLabels: Record<GradingCallFailure, string> = {
  generation: 'Réponse finale absente ou interrompue', syntax: 'JSON illisible',
  structure: 'Réponse hors contrat', rubric: 'Réponse hors barème',
  transport: 'Transport interrompu', provider: 'Requête refusée ou interrompue par le fournisseur',
  engine: 'Erreur interne du moteur',
};

export class GradingResponseFailure extends Error {
  constructor(readonly stage: GradingCallFailure, message: string, cause?: unknown) {
    super(message, { cause });
  }
}
export const gradingFailureOf = (cause: unknown): GradingCallFailure =>
  cause instanceof GradingResponseFailure ? cause.stage : 'engine';

export const gradingStopLabels = {
  'not-retryable': 'Pas de relance automatique pour cette erreur.',
  exhausted: 'Tentatives de correction épuisées.',
  'before-generation': 'Aucun appel de correction lancé.',
} as const;
export type GradingStop = keyof typeof gradingStopLabels;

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
  failure?: GradingCallFailure;
  rejectedZooms?: number;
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
  failure?: GradingCallFailure;
  retryStopped?: GradingStop;
}

export type GradingDiagnosticEvent =
  | { type: 'wave'; correctionId: string; assignmentId?: string; copyId?: string; wave: AiWave }
  | { type: 'call'; call: GradingCallDiagnostic; normalized?: string }
  | { type: 'result'; target: GradingTarget; result: GradingResult; attempts: number; failure?: GradingCallFailure; retryStopped?: GradingStop };

