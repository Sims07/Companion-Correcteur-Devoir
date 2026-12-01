import type { ModelBinding, ExecutionStrategy, InferenceParameters } from '../domain/executionProfile.ts';
import type { AiCallScope } from '../domain/aiCallScheduling.ts';

export interface EvaluationUnit extends AiCallScope {
  instruction: string;
  evidence: readonly string[];
}
export type UnitResult =
  | { status: 'proposed'; points: number; evidence: readonly string[]; uncertainties: readonly string[] }
  | { status: 'unassessed'; reason: string };

export interface EvaluationProvider {
  evaluate(unit: EvaluationUnit, binding: ModelBinding, strategy: ExecutionStrategy, signal: AbortSignal, parameters?: InferenceParameters): Promise<UnitResult>;
}
