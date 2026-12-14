import { describe, expect, it } from 'vitest';
import { applyRubricDictation } from '../../src/correction/domain/rubricDictation.ts';
import { notebookQuestions } from '../../src/correction/domain/notebookRoster.ts';
import { validNotebookQuestions } from '../../src/correction/domain/voiceNotebook.ts';
import { validateRubric } from '../../src/correction/domain/rubric.ts';

const row = { id: 'a', title: 'Mitose', description: 'À conserver', maxPoints: 2 };
const points = { numero: '1', title: null, points: 4.5 };
const patch = { count: null, ambiguous: false, changes: [points] };
const newId = () => crypto.randomUUID();

describe('dictée du barème', () => {
  it('creates only the announced questions and distinguishes missing points from zero', () => {
    const draft = applyRubricDictation([], 'Mon barème comporte cinq questions', { ...patch, count: 5, changes: [] }, newId);
    expect(draft).toHaveLength(5);
    expect(draft.every(item => !item.title && item.pointsPending)).toBe(true);
    const titled = applyRubricDictation(draft, 'Question 1, Mitose', { ...patch, changes: [{ numero: '1', title: 'Mitose', points: null }] }, newId);
    expect(validNotebookQuestions(notebookQuestions([titled[0]]))).toBe(false);
    expect(validateRubric({ title: 'Test', criteria: [titled[0]] }).valid).toBe(false);
    const complete = applyRubricDictation(titled, 'La première vaut zéro point', { ...patch, changes: [{ ...points, points: 0 }] }, newId);
    expect(validNotebookQuestions(notebookQuestions([complete[0]]))).toBe(true);
    expect(complete[0].id).toBe(draft[0].id);
    expect(complete[4]).toBe(draft[4]);
  });

  it('edits by displayed number and appends without overwriting existing metadata', () => {
    const source = [{ ...row, questionNumber: '3' }];
    const result = applyRubricDictation(source, 'Question 3, quatre virgule cinq points. Ajoute Méiose à trois points.', {
      ...patch, changes: [{ ...points, numero: '3' }, { numero: '2', title: 'Méiose', points: 3 }],
    }, newId);
    expect(result[0]).toEqual({ ...source[0], maxPoints: 4.5 });
    expect(result[1]).toMatchObject({ title: 'Méiose', maxPoints: 3 });
    expect(source[0].maxPoints).toBe(2);
  });

  it.each([null, {}, { ...patch, ambiguous: true }, { ...patch, count: 0 }, { ...patch, count: 101 },
    { ...patch, changes: [points, points] }, { ...patch, changes: [{ ...points, points: 7 }] },
    { ...patch, changes: [{ ...points, title: 'Titre inventé' }] }, { ...patch, changes: [points, { ...points, numero: '5' }] },
    { ...patch, changes: [{ ...points, points: -1 }] }, { ...patch, changes: [{ ...points, points: 4.501 }] },
  ])('refuses malformed, ambiguous or unsupported changes atomically %j', response => {
    expect(() => applyRubricDictation([row], 'Question 1, 4,5 points', response, newId)).toThrow();
    expect(row.maxPoints).toBe(2);
  });
});

it('rejects a wrong question reference and an inverted sign', () => {
  for (const spoken of ['Question 2, 4,5 points', 'Question 1, moins 4,5 points', 'Question 1, -4.5 points']) {
    expect(() => applyRubricDictation([row], spoken, patch, newId)).toThrow();
  }
});

it('rejects swapped point values even when both were pronounced', () => {
  const spoken = 'Question 1, Mitose, deux points. Question 2, Méiose, trois points.';
  const changes = [{ numero: '1', title: 'Mitose', points: 2 }, { numero: '2', title: 'Méiose', points: 3 }];
  expect(applyRubricDictation([], spoken, { ...patch, changes }, newId).map(q => q.maxPoints)).toEqual([2, 3]);
  const swapped = changes.map(change => ({ ...change, points: 5 - change.points }));
  expect(() => applyRubricDictation([], spoken, { ...patch, changes: swapped }, newId)).toThrow();
});
