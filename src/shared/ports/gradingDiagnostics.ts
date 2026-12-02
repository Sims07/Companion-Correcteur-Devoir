import type { GradingDiagnosticEvent, GradingTarget } from '../domain/gradingDiagnostics.ts';
export type { GradingTarget, GradingResult, GradingBusinessValidation, GradingCallDiagnostic, GradingTargetDiagnostic } from '../domain/gradingDiagnostics.ts';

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
