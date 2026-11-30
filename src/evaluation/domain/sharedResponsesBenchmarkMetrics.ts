import type { ResponsesRoundMetrics } from '../../shared/domain/sharedResponsesContext.ts';

export function inspectionBenefit(before: number | null, after: number | null, reference: number, unresolved: boolean): 'beneficial' | 'neutral' | 'degrading' | 'unresolved' | 'unmeasurable' {
  if (unresolved) return 'unresolved';
  if (before === null || after === null) return 'unmeasurable';
  const delta = Math.abs(after - reference) - Math.abs(before - reference);
  if (Math.abs(delta) < .001) return 'neutral';
  return delta < 0 ? 'beneficial' : 'degrading';
}

/** Export only app-owned error categories. Provider messages can echo payloads. */
export function benchmarkError(message: string) {
  if (/^HTTP [1-5]\d\d$/.test(message)) return message;
  if (message === 'Annulé' || message === 'incomplete' || message === 'failed') return message;
  if (message.startsWith('Contexte Responses indisponible') || message.startsWith('Contexte Responses décisionnel')) return 'Contexte Responses indisponible';
  if (message.includes('[diagram-output:inspection]')) return 'Demande d’inspection invalide ou non résolue';
  if (message.includes('[diagram-output:')) return 'Correction hors contrat';
  return 'Échec de la requête ou de la validation';
}

export function campaignRound(round: ResponsesRoundMetrics, start: number) {
  const { startedAt, error, ...metrics } = round;
  return { ...metrics, ...(startedAt === undefined ? {} : { offsetMs: Math.max(0, startedAt - start) }),
    ...(error ? { error: benchmarkError(error) } : {}) };
}

export function summarizeDecisionFamilies(leaves: readonly {
  criterionId: string;
  subcriterionId?: string;
  decision?: { accepted: boolean; correct: boolean | null; fallback: boolean; letter: string | null };
}[]) {
  const summaries: Record<string, { accepted: number; exact: number; errors: number; indeterminate: number; fallbacks: number }> = {};
  for (const { criterionId, subcriterionId, decision } of leaves) {
    if (!decision) continue;
    const family = subcriterionId === 'drawing-proportions' ? 'proportions'
      : subcriterionId === 'drawing-neighbors' ? 'structures'
      : subcriterionId === 'legends-visible' ? 'leaders'
      : criterionId;
    const entry = summaries[family] ??= { accepted: 0, exact: 0, errors: 0, indeterminate: 0, fallbacks: 0 };
    if (decision.accepted) entry.accepted++;
    if (decision.correct === true) entry.exact++;
    if (decision.correct === false) entry.errors++;
    if (decision.letter === 'D') entry.indeterminate++;
    if (decision.fallback) entry.fallbacks++;
  }
  return summaries;
}
