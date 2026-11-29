import { runCriterionWorkers, type CriterionWorkerLevel } from './criterionConcurrency.ts';

/** Release the primary slot on escalation and resume the same isolated conversation after the barrier. */
export async function runInspectionWorkers(count: number, primary: CriterionWorkerLevel,
  secondary: CriterionWorkerLevel, signal: AbortSignal | undefined,
  visit: (index: number, inspect: () => Promise<void>) => Promise<void>) {
  const queue: { resume: () => void; reject: (error: unknown) => void; work: Promise<void> }[] = [];
  try {
    await runCriterionWorkers(count, primary, signal, async index => {
      let release!: () => void;
      const suspended = new Promise<void>(resolve => { release = resolve; });
      let admission: Promise<void> | undefined;
      const work = Promise.resolve().then(() => visit(index, () => {
        if (!admission) {
          admission = new Promise<void>((resume, reject) => queue.push({ resume, reject, work }));
          release();
        }
        return admission;
      }));
      await Promise.race([work, suspended]);
    });
    await runCriterionWorkers(queue.length, primary < secondary ? primary : secondary, signal, async index => {
      const entry = queue[index]!;
      entry.resume();
      await entry.work;
    });
  } catch (error) {
    for (const entry of queue) entry.reject(error);
    throw error;
  } finally {
    await Promise.allSettled(queue.map(entry => entry.work));
  }
}
