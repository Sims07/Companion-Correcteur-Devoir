import type { GradingTargetDiagnostic } from '../../shared/domain/gradingDiagnostics.ts';

export function hasGradingAnomaly(target: GradingTargetDiagnostic): boolean {
  return target.attempts > 1 || target.calls.some(call =>
    call.syntax === 'repairable' || call.syntax === 'invalid' || call.validation === 'invalid'
    || call.validation === 'not-run' || call.purpose !== 'grading');
}

export function summarizeGradingDiagnostics(targets: readonly GradingTargetDiagnostic[]) {
  const calls = targets.flatMap(target => target.calls);
  const directlyValid = calls.filter(call => call.syntax === 'valid').length;
  const repaired = calls.filter(call => call.repair !== undefined).length;
  const assessedSyntax = calls.filter(call => call.syntax !== undefined).length;
  const finishedLeaves = targets.filter(target => target.target.kind === 'subcriterion' &&
    (target.result === 'validated' || target.result === 'review' || target.result === 'failed'));
  const validatedLeaves = finishedLeaves.filter(target => target.result === 'validated').length;
  return {
    directlyValid,
    repaired,
    syntaxRepairRate: assessedSyntax ? 100 * repaired / assessedSyntax : null,
    avoided: targets.filter(target => target.result === 'validated' && target.attempts === 1
      && target.calls.length === 1 && target.calls[0]?.repair && target.calls[0].validation === 'valid'
      && target.calls[0].repair !== 'envelope' && target.calls[0].repair !== 'markdown-suffix').length,
    generativeRepairs: calls.filter(call => call.purpose === 'repair').length,
    relaunches: targets.reduce((sum, target) => sum + Math.max(0, target.attempts - 1), 0)
      + calls.filter(call => call.purpose === 'retry').length,
    finalFailures: targets.filter(target => target.result === 'failed').length,
    recovered: targets.filter(target => target.result === 'validated' && hasGradingAnomaly(target)).length,
    validatedLeaves,
    finishedLeaves: finishedLeaves.length,
    leafValidationRate: finishedLeaves.length ? 100 * validatedLeaves / finishedLeaves.length : null,
  };
}
