import { expect, it } from 'vitest';
import { summarizeGradingDiagnostics } from '../src/shell/domain/gradingObservability.ts';
import type { GradingCallDiagnostic, GradingTargetDiagnostic } from '../src/shared/ports/gradingDiagnostics.ts';

it('counts each call and finished target once and excludes merely cosmetic repairs from avoided calls', () => {
  const fixture = (targetId: string, result: GradingTargetDiagnostic['result'], call?: Partial<GradingCallDiagnostic>): GradingTargetDiagnostic => {
    const target = { correctionId: 'run', targetId, kind: 'subcriterion' as const };
    return { target, result, attempts: 1,
      calls: call ? [{ id: targetId, target, attempt: 1, purpose: 'grading', validation: 'valid', ...call }] : [] };
  };
  expect(summarizeGradingDiagnostics([
    fixture('root', 'validated', { syntax: 'repairable', repair: 'missing-root-brace' }),
    fixture('wrapper', 'validated', { syntax: 'repairable', repair: 'envelope' }),
    fixture('valid', 'validated', { syntax: 'valid' }),
    fixture('invalid', 'failed', { syntax: 'invalid', validation: 'not-run' }),
    fixture('cancelled', 'cancelled'),
    fixture('pending', 'pending'),
    fixture('review', 'review'),
  ])).toMatchObject({
    directlyValid: 1, repaired: 2, syntaxRepairRate: 50, avoided: 1, finalFailures: 1, recovered: 2,
    validatedLeaves: 3, finishedLeaves: 5, leafValidationRate: 60,
  });
  expect(summarizeGradingDiagnostics([])).toMatchObject({ syntaxRepairRate: null, leafValidationRate: null });
});
