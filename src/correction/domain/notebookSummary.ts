import type { Notebook } from './voiceNotebook.ts';
import { readNotebookResults } from './voiceNotebookResults.ts';

export type NotebookJob = Pick<import('./backgroundCorrection.ts').BackgroundJobSummary, 'assignmentId' | 'status' | 'regradeOfCorrectionId'>;

export function notebookSummary(book: Notebook, results = readNotebookResults(book), jobs: readonly NotebookJob[] = []) {
  const pending = jobs.filter(job => job.assignmentId === book.assignmentId && job.status !== 'completed');
  const existing = new Set(book.copies.flatMap(copy => copy.archivedCorrection
    ? [copy.archivedCorrection.id, copy.archivedCorrection.rootId] : []));
  const additional = pending.filter(job => !job.regradeOfCorrectionId || !existing.has(job.regradeOfCorrectionId));
  const count = results.rows.length + additional.length;
  const { rows, completed, average, max } = results;
  return {
    completed, average, max, count,
    incomplete: rows.filter(row => row.answered > 0 && row.total === null).length,
    active: rows.find(row => row.id === book.activeCopyId)?.label,
    finished: !pending.length && rows.length > 0 && rows.length === completed,
  };
}

export function gradingProgress(rubricReady: boolean, summary?: ReturnType<typeof notebookSummary>): 'rubric' | 'empty' | 'entering' | 'complete' {
  if (!rubricReady) return 'rubric';
  if (summary?.finished) return 'complete';
  if (summary && (summary.completed > 0 || summary.incomplete > 0)) return 'entering';
  return 'empty';
}
