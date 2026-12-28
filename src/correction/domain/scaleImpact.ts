import { reweightNotebook, type Notebook } from './voiceNotebook.ts';
import { readNotebookBoxPlot, readNotebookResults } from './voiceNotebookResults.ts';

// Compare on a common scale even when the teacher changes the total.
export function normalizedResults(notebook: Notebook) {
  const result = readNotebookResults(notebook);
  const factor = result.max > 0 ? 20 / result.max : 0;
  const median = readNotebookBoxPlot(result)?.median ?? result.average;
  return {
    scores: result.rows.flatMap(row => row.total === null || !factor ? [] :
      [{ id: row.id, label: row.label, score: row.total * factor }]),
    average: (result.average ?? 0) * factor,
    median: (median ?? 0) * factor,
    deviation: result.completed < 2 ? null : (result.deviation ?? 0) * factor,
    passed: result.rows.filter(row => row.total !== null && result.max > 0 && row.total * 2 >= result.max).length,
  };
}

export function scaleImpact(notebook: Notebook, changes: ReadonlyMap<string, number>) {
  return compareScales(notebook, reweightNotebook(notebook, changes));
}

export function compareScales(notebook: Notebook, next: Notebook) {
  const before = normalizedResults(notebook);
  const after = normalizedResults(next);
  const rows = before.scores.map(({ id, label, score }, i) => {
    const next = after.scores[i].score;
    return { id, label, score, next, delta: Math.abs(next - score) < 1e-9 ? 0 : next - score };
  });
  const losses = rows.filter(row => row.delta < 0);
  const gains = rows.filter(row => row.delta > 0);
  return { before, after, rows, losses, gains, stable: rows.length - losses.length - gains.length };
}
