import { observeAiCalls, type AiCallScope, type ScheduleAiCall, type ScheduledAiCall, type createAiWaveScheduler } from '../domain/aiCallScheduling.ts';
import { runCriterionWorkers, type CriterionWorkerLevel } from '../domain/criterionConcurrency.ts';
import { runInspectionWorkers } from '../domain/inspectionWorkers.ts';

export interface CriterionDispatch {
  scopes: readonly AiCallScope[];
  level: CriterionWorkerLevel;
  firstUseful: boolean;
  inspection: boolean;
  inspectionConcurrency: CriterionWorkerLevel;
  waves?: ReturnType<typeof createAiWaveScheduler>;
  signal?: AbortSignal;
  onCall?: (call: ScheduledAiCall) => void;
  onActive?: (count: number) => void;
}

/** Calls visit in input coordinates even when the prefix warms up in a separate phase. */
export async function dispatchCriteria(plan: CriterionDispatch,
  visit: (index: number, inspect?: () => Promise<void>, schedule?: ScheduleAiCall) => Promise<void>) {
  let active = 0;
  const adjust = (change: number) => plan.onActive?.(active += change);
  async function continuous(index: number, inspect?: () => Promise<void>) {
    adjust(1);
    try {
      await visit(index, inspect && (async () => {
        adjust(-1);
        try { await inspect(); } finally { adjust(1); }
      }), plan.onCall ? observeAiCalls(plan.signal, plan.onCall, plan.scopes[index]) : undefined);
    } finally { adjust(-1); }
  }
  function run(start: number, count: number, level: CriterionWorkerLevel) {
    if (plan.waves) return plan.waves.run(plan.scopes.slice(start, start + count), (index, schedule) =>
      visit(start + index, plan.inspection ? async () => {} : undefined, schedule), level);
    if (plan.inspection) return runInspectionWorkers(count, level, plan.inspectionConcurrency, plan.signal,
      (index, inspect) => continuous(start + index, inspect));
    return runCriterionWorkers(count, level, plan.signal, index => continuous(start + index));
  }
  if (plan.firstUseful && plan.level > 1 && plan.scopes.length > 1) {
    await run(0, 1, 1);
    await run(1, plan.scopes.length - 1, plan.level);
  } else {
    await run(0, plan.scopes.length, plan.level);
  }
}
