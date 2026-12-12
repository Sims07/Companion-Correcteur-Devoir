import type { Notebook } from './voiceNotebook.ts';
import { readNotebookResults } from './voiceNotebookResults.ts';

export function notebookSummary(book: Notebook) {
  const { rows, completed, average, max } = readNotebookResults(book);
  return {
    completed, average, max, count: rows.length,
    incomplete: rows.filter(row => row.answered > 0 && row.total === null).length,
    active: rows.find(row => row.id === book.activeCopyId)?.label,
    finished: rows.length > 0 && rows.length === completed,
  };
}
