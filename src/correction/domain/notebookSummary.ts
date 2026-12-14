import type { Notebook } from './voiceNotebook.ts';
import { readNotebookResults } from './voiceNotebookResults.ts';

export function notebookSummary(book: Notebook, results = readNotebookResults(book)) {
  const { rows, completed, average, max } = results;
  return {
    completed, average, max, count: rows.length,
    incomplete: rows.filter(row => row.answered > 0 && row.total === null).length,
    active: rows.find(row => row.id === book.activeCopyId)?.label,
    finished: rows.length > 0 && rows.length === completed,
  };
}

export function gradingProgress(rubricReady: boolean, summary?: ReturnType<typeof notebookSummary>): 'rubric' | 'empty' | 'entering' | 'complete' {
  if (!rubricReady) return 'rubric';
  if (summary?.finished) return 'complete';
  if (summary && (summary.completed > 0 || summary.incomplete > 0)) return 'entering';
  return 'empty';
}
