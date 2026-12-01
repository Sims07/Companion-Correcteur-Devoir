export const criterionLevels = [1, 2, 4, 8] as const;
export type CriterionLevel = typeof criterionLevels[number];
/** Extended worker limits are experimental; production profile levels remain unchanged. */
export type CriterionWorkerLevel = CriterionLevel | 12 | 16;

/** Drain active workers before returning, including when persistence or a request fails. */
export async function runCriterionWorkers(count: number, level: CriterionWorkerLevel, signal: AbortSignal | undefined,
  visit: (index: number) => Promise<void>) {
  let next = 0;
  let failed = false;
  let cause: unknown;
  async function worker() {
    while (!failed && next < count) {
      signal?.throwIfAborted();
      const index = next++;
      try { await visit(index); }
      catch (error) {
        if (!failed) cause = error;
        failed = true;
      }
    }
  }
  const settled = await Promise.allSettled(Array.from({ length: Math.min(level, count) }, worker));
  signal?.throwIfAborted();
  if (failed) throw cause;
  for (const result of settled) if (result.status === 'rejected') throw result.reason;
}

export type DiagramGranularity = 'auto' | 'criterion' | 'subcriterion';

/** Keep the historical grouping when it can fill the workers. Explicit
 * subcriterion mode is available even for sequential quality comparisons. */
export function resolveDiagramGranularity(mode: DiagramGranularity | undefined, level: CriterionWorkerLevel, parentCount: number): 'criterion' | 'subcriterion' {
  return mode === 'criterion' || mode === 'subcriterion' ? mode : level > parentCount && level > 1 ? 'subcriterion' : 'criterion';
}
