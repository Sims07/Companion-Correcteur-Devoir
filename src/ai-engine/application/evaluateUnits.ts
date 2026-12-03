import { dispatchCriteria } from './dispatchCriteria.ts';
import { createAiWaveScheduler, type ScheduledAiCall } from '../domain/aiCallScheduling.ts';
import type { ExecutionPlan } from '../domain/executionProfile.ts';
import type { EvaluationProvider, EvaluationUnit, UnitResult } from '../ports/evaluation.ts';

export function evaluateUnits(plan: ExecutionPlan, units: readonly EvaluationUnit[], provider: EvaluationProvider,
  observe?: (unit: EvaluationUnit, result: UnitResult) => void, onCall?: (call: ScheduledAiCall) => void) {
  const controller = new AbortController();
  const { signal } = controller;
  const { profile } = plan;
  // Generic units have no server calibration. Auto uses the engine's safe
  // fallback here; the Correction pipelines calibrate against the real copy.
  const ceiling = profile.concurrency === 'auto' ? 1 : profile.concurrency;
  const level = profile.parameters?.prefixMode === 'sequential' ? 1 : ceiling;
  const wave = profile.scheduling === 'synchronized-waves' ? createAiWaveScheduler(level, ceiling,
    signal, event => { if (event.finishedAt !== undefined) event.calls.forEach(call => onCall?.(call)); }) : undefined;
  const results: UnitResult[] = [];
  const completed = dispatchCriteria({ scopes: units, level, waves: wave, firstUseful: profile.parameters?.prefixMode === 'first-useful',
    inspection: false, inspectionConcurrency: 1, signal, onCall }, async (index, _inspect, schedule) => {
    const unit = units[index]!;
    const call = schedule ?? ((_metadata, run) => run({}));
    let result: UnitResult;
    try {
      result = await call({ kind: profile.strategy === 'generative' ? 'generation' : 'decision' },
        () => provider.evaluate(unit, plan.primary.binding, profile.strategy, signal, profile.parameters));
      signal.throwIfAborted();
      const fallback = plan.fallback;
      if (result.status === 'unassessed' && fallback) {
        result = await call({ kind: 'fallback' }, () => provider.evaluate(unit, fallback.binding, 'generative', signal, profile.parameters));
      }
    } catch (cause) {
      signal.throwIfAborted();
      result = { status: 'unassessed', reason: cause instanceof Error ? cause.message : String(cause) };
    }
    signal.throwIfAborted();
    results[index] = result;
    observe?.(unit, result);
  }).then(() => { signal.throwIfAborted(); return results; });
  return { completed, cancel: () => controller.abort() };
}
