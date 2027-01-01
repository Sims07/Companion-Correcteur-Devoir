import { configureIndividualBonus, enterIndividualBonus, individualBonusPoints } from "../../src/correction/domain/individualBonus.ts";
import { addBonus, bonusPdfSummary } from "../../src/correction/domain/notebookBonus.ts";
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

describe('bonus individuel du professeur', () => {
  it('preserves completed and incomplete marks, adds only the chosen bonus and reloads in thousandths', () => {
    const initial = scores(scores(create(), 'a', 5, 4.875), 'b', 5);
    const enabled = configureIndividualBonus(initial, true);
    expect(enabled.questions).toEqual(initial.questions);
    expect(enabled.copies).toEqual(initial.copies);
    expect(readNotebookResults(enabled)).toEqual(readNotebookResults(initial));
    const withBonus = withNotebookProgress(enabled, enterIndividualBonus(enabled, 'a', 0.125));
    expect(readNotebookResults(withBonus)).toMatchObject({ max: 10, completed: 1, total: 10, average: 10 });
    expect(readNotebookResults(withBonus).rows[1].total).toBeNull();
    const partial = enterIndividualBonus(withBonus, 'b', 1);
    expect(readNotebookResults(partial).rows[1].total).toBeNull();
    expect(parseStoredNotebook(JSON.parse(JSON.stringify(partial)), 'test')).toEqual(partial);
    expect(enterIndividualBonus(partial, 'a', 5.125).copies[0].individualBonusPoints).toBe(5.125);
    expect(() => enterIndividualBonus(partial, 'a', 0.1234)).toThrow();
    expect(configureIndividualBonus(partial, false).copies).toEqual(initial.copies);
    expect(readNotebookResults(configureIndividualBonus(partial, false))).toEqual(readNotebookResults(initial));
    expect(individualBonusPoints(addNotebookCopy(partial, 'n', 'Nora').copies.at(-1)!)).toBe(0);
    expect(notebookPrompt(partial, 'dictée fictive')).not.toContain('individualBonus');
  });

  it('does not remove an existing uncapped question bonus when the personal bonus hits the cap', () => {
    const initial = scores(create(), 'a', 5, 5);
    const uncapped = addBonus(initial, 'a', new Map([['b', 5]]), false);
    const bonus = enterIndividualBonus(configureIndividualBonus(uncapped, true), 'a', 1);
    expect(readNotebookResults(bonus).rows[0].total).toBe(15);
    expect(readNotebookResults(bonus).max).toBe(10);
    expect(bonusPdfSummary(bonus, bonus.copies[0])).toMatchObject({ score: 15, maximum: 10 });
  });
});

it('migrates an existing configured individual bonus without losing awarded marks or changing totals, then permits higher values', () => {
  const initial = scores(create(), 'a', 3, 3);
  const old = { ...initial, individualBonusMax: 1, copies: initial.copies.map((copy,i) =>
    i === 0 ? { ...copy, individualBonusPoints: 0.625 } : copy) };
  const migrated = parseStoredNotebook(JSON.parse(JSON.stringify(old)), 'test');
  expect(migrated.individualBonusEnabled).toBe(true);
  expect(migrated).not.toHaveProperty('individualBonusMax');
  expect(readNotebookResults(migrated).rows[0].total).toBe(6.625);
  const higher = enterIndividualBonus(migrated, 'a', 2.125);
  expect(readNotebookResults(higher).rows[0].total).toBe(8.125);
  const capped = enterIndividualBonus(higher, 'a', 15);
  expect(parseStoredNotebook(capped, 'test').copies[0].individualBonusPoints).toBe(15);
  expect(readNotebookResults(capped).rows[0].total).toBe(10);
});
