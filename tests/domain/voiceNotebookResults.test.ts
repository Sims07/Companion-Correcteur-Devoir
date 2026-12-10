import { describe, expect, it } from 'vitest';
import { addNotebookCopy, applyNotebookCommands, createNotebook, notebookPrompt, parseStoredNotebook } from '../../src/correction/domain/voiceNotebook.ts';
import { notebookHistoryLimit, readNotebookProgress, readNotebookResults, withNotebookProgress } from '../../src/correction/domain/voiceNotebookResults.ts';

const create = () => addNotebookCopy(addNotebookCopy(createNotebook('test', [
  { id: 'a', label: 'Partie A', maxPoints: 5 },
  { id: 'b', label: 'Partie B', maxPoints: 5 },
]), 'a', 'Alix'), 'b', 'Camille');

const scores = (notebook: ReturnType<typeof create>, copyId: string, a: number, b?: number) =>
  applyNotebookCommands(notebook, { needsClarification: false, commands: [
    { type: 'open', copyId }, { type: 'score', copyId, questionId: 'a', points: a },
    ...(b === undefined ? [] : [{ type: 'score', copyId, questionId: 'b', points: b }]),
  ] });

describe('résultats du Carnet', () => {
  it('distinguishes an explicit zero from a partial grade and calculates the population deviation', () => {
    const initial = scores(scores(create(), 'a', 0, 0), 'b', 5);
    expect(readNotebookResults(initial)).toMatchObject({
      max: 10, completed: 1, total: 0, average: 0,
      rows: [{ label: 'Alix', answered: 2, total: 0 }, { label: 'Camille', answered: 1, total: null }],
    });
    expect(readNotebookResults(scores(initial, 'b', 5, 5))).toMatchObject({ completed: 2, average: 5, deviation: 5 });
    expect(readNotebookResults(create())).toMatchObject({ average: null, deviation: null });
  });

  it('saves only changes to the average or count, retains earlier observations, and includes undo', () => {
    const initial = create();
    const partial = withNotebookProgress(initial, scores(initial, 'a', 2));
    expect(readNotebookProgress(partial)).toEqual([]);
    const complete = withNotebookProgress(partial, scores(partial, 'a', 2, 4));
    const proposal = scores(complete, 'a', 3, 5);
    expect(readNotebookProgress(complete).map(x => x.total)).toEqual([6]);
    const edit = withNotebookProgress(complete, proposal);
    const extraCopy = withNotebookProgress(edit, addNotebookCopy(edit, 'c', 'Mia'));
    expect(readNotebookProgress(extraCopy).map(x => x.total)).toEqual([6, 8]);
    const undo = withNotebookProgress(edit, { ...complete, revision: edit.revision + 1 });
    expect(readNotebookProgress(undo).map(x => x.total)).toEqual([6, 8, 6]);
  });

  it('starts old data from one observed baseline, with no fabricated chronological marks', () => {
    const legacy = scores(scores(create(), 'a', 3, 3), 'b', 2, 3);
    const stored = parseStoredNotebook(legacy, 'test');
    expect(readNotebookProgress(stored)).toEqual([{ revision: legacy.revision, completed: 2, total: 11 }]);
    const next = withNotebookProgress(stored, scores(stored, 'b', 3, 3));
    expect(readNotebookProgress(next).map(x => x.total)).toEqual([11, 12]);
    expect(parseStoredNotebook(next, 'test')).toEqual(next);
    expect(notebookPrompt(next, 'consigne fictive')).not.toContain('averageHistory');
    const invalidHistory = parseStoredNotebook({ ...next, averageHistory: [{ revision: -1, completed: 2, total: 12 }] }, 'test');
    expect(invalidHistory.copies).toEqual(next.copies);
    expect(readNotebookProgress(invalidHistory)).toHaveLength(1);
  });

  it('bounds retained observations', () => {
    let notebook = create();
    for (let index = 0; index <= notebookHistoryLimit; index += 1) {
      notebook = withNotebookProgress(notebook, scores(notebook, 'a', index % 2, 1));
    }
    const progress = readNotebookProgress(notebook);
    expect(progress).toHaveLength(notebookHistoryLimit);
    expect(progress.at(-1)?.revision).toBe(notebook.revision);
  });
});
