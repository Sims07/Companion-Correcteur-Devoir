import type { BackgroundCorrectionJob } from '../domain/backgroundCorrection.ts';
import type { LocalCorrection } from '../domain/localCorrection.ts';
import type { Rubric } from '../domain/rubric.ts';
import { createRegradingJob, type planBatchRegrading, type RegradingAssignment, type RegradingOptions } from './regradingJob.ts';

/** Hydrate one copy at a time. Never start the queue while it is still being prepared. */
export async function stageBatchRegrading({
  plan, assignment, fromNotebook, signal, rubricFor, options, loadFullQueuedJob, loadArchive, retry, enqueue,
}: {
  plan: ReturnType<typeof planBatchRegrading>;
  assignment: RegradingAssignment;
  fromNotebook: boolean;
  signal: AbortSignal;
  rubricFor: (textOnly: boolean) => Rubric;
  options: () => RegradingOptions;
  loadFullQueuedJob: (id: string) => Promise<BackgroundCorrectionJob | null>;
  loadArchive: (id: string) => Promise<LocalCorrection | null | undefined>;
  retry: (id: string, flow: BackgroundCorrectionJob['gradingFlow'], overrides: { rubric: Rubric; question: string; deferStart: true }) => Promise<void>;
  enqueue: (job: BackgroundCorrectionJob) => Promise<void>;
}) {
  const { question: currentQuestion, isScientificDiagram: scientific } = assignment;
  const staged: string[] = [];
  let unavailable = 0;
  for (const summary of plan.queue) {
    signal.throwIfAborted();
    try {
      const job = await loadFullQueuedJob(summary.id);
      signal.throwIfAborted();
      if (!job || job.assignmentId !== assignment.id || !job.images.length || job.images.some(image => !image.base64)) {
        unavailable += 1;
        continue;
      }
      const currentRubric = rubricFor(job.notebookTextOnly === true);
      if (!currentRubric.criteria.length) { unavailable += 1; continue; }
      await retry(job.id, scientific ? 'scientific-diagram-direct' : undefined,
        { rubric: currentRubric, question: currentQuestion, deferStart: true });
      staged.push(job.id);
    } catch { signal.throwIfAborted(); unavailable += 1; }
  }
  for (const correction of plan.archived) {
    signal.throwIfAborted();
    try {
      const archived = correction.imagesDeferred ? await loadArchive(correction.id) : correction;
      signal.throwIfAborted();
      if (!archived?.snapshot || (archived.assignmentId && archived.assignmentId !== assignment.id)) { unavailable += 1; continue; }
      const textOnly = !scientific && (archived.snapshot.notebookTextOnly === true || fromNotebook);
      const job = createRegradingJob(archived, {
        id: assignment.id, question: currentQuestion, rubric: rubricFor(textOnly),
        correctionMode: assignment.correctionMode, isScientificDiagram: scientific,
      }, options());
      await enqueue({ ...job, labelManuallyEdited: true, notebookTextOnly: textOnly, holdForTeacher: true });
      staged.push(job.id);
    } catch { signal.throwIfAborted(); unavailable += 1; }
  }
  signal.throwIfAborted();
  return { staged, unavailable };
}
