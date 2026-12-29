import { describe, expect, it } from 'vitest';
import { addNotebookCopy, applyNotebookCommands, createNotebook, matchesNotebookSource, parseStoredNotebook,
  reweightNotebook } from '../../src/correction/domain/voiceNotebook.ts';
import { readNotebookProgress, readNotebookResults, readPreviousNotebookProgress, withNotebookProgress } from '../../src/correction/domain/voiceNotebookResults.ts';

const original = [{ id: 'a', label: 'Schéma', maxPoints: 4 }, { id: 'b', label: 'Légendes', maxPoints: 3 }];
const score = (copyId: string, entries: [string, number][]) => ({
  needsClarification: false,
  commands: entries.map(([questionId, points]) => ({ type: 'score', copyId, questionId, points })),
});
const seed = () => addNotebookCopy(createNotebook('test', original), 'mia', 'Mia');

describe('adjusting the scale of a notebook', () => {
  it('updates all copies and results without filling blanks or changing the source rubric', () => {
    const initial = applyNotebookCommands(seed(), score('mia', [['a', 2], ['b', 1]]));
    const withNoah = addNotebookCopy(initial, 'noah', 'Noah');
    const before = applyNotebookCommands(withNoah, score('noah', [['a', 0]]));
    const next = reweightNotebook(before, new Map([['a', 8]]));
    expect(next.revision).toBe(before.revision + 1);
    expect(next.copies.map(copy => copy.points)).toEqual([{ a: 4, b: 1 }, { a: 0 }]);
    expect(before.copies.map(copy => copy.points)).toEqual([{ a: 2, b: 1 }, { a: 0 }]);
    expect(readNotebookResults(next)).toMatchObject({ max: 11, average: 5, completed: 1 });
    expect(matchesNotebookSource(next, original)).toBe(true);
    expect(matchesNotebookSource(next, next.questions)).toBe(false);
    expect(parseStoredNotebook(next, 'test')).toEqual(next);
    expect(reweightNotebook(next, new Map([['a', 8]]))).toBe(next);
  });

  it('retains the awarded ratio through rounding, then starts from a newly entered mark', () => {
    const start = applyNotebookCommands(seed(), score('mia', [['b', 1]]));
    const small = reweightNotebook(start, new Map([['b', 1]]));
    expect(small.copies[0].points.b).toBe(0.33);
    expect(reweightNotebook(parseStoredNotebook(small, 'test'), new Map([['b', 3]])).copies[0].points.b).toBe(1);
    const edited = applyNotebookCommands(small, score('mia', [['b', 0.5]]));
    expect(reweightNotebook(edited, new Map([['b', 3]])).copies[0].points.b).toBe(1.5);
    const cleared = applyNotebookCommands(small, { needsClarification: false,
      commands: [{ type: 'clear', copyId: 'mia', questionId: 'b' }] });
    expect(reweightNotebook(cleared, new Map([['b', 3]])).copies[0].points).toEqual({});
  });

  it('retains old observations, but the live curve starts on the new scale even when its total is unchanged', () => {
    const start = seed();
    const before = withNotebookProgress(start, applyNotebookCommands(start, score('mia', [['a', 2], ['b', 1]])));
    const newScale = withNotebookProgress(before, reweightNotebook(before, new Map([['a', 5], ['b', 2]])));
    const restored = parseStoredNotebook(newScale, 'test');
    expect(readNotebookProgress(restored)).toEqual([{ revision: restored.revision, completed: 1, total: 3.17,
      max: 7, scaleRevision: restored.revision }]);
    expect(readPreviousNotebookProgress(restored)).toEqual([{ revision: before.revision, completed: 1, total: 3, max: 7 }]);
    const second = withNotebookProgress(restored, reweightNotebook(restored, new Map([['a', 1], ['b', 1]])));
    expect(readPreviousNotebookProgress(parseStoredNotebook(second, 'test')).map(entry => entry.max)).toEqual([7, 7]);
    expect(readNotebookProgress(second)[0].max).toBe(2);
  });

  it.each([0, -1, 0.0003, Infinity, NaN, 10001])('rejects invalid new maxima %s atomically', invalid => {
    const before = applyNotebookCommands(seed(), score('mia', [['a', 2]]));
    expect(() => reweightNotebook(before, new Map([['a', 8], ['b', invalid]]))).toThrow(/maximum positif/);
    expect(before.copies[0].points.a).toBe(2);
  });
});
