import { expect, test } from 'vitest';
import { lostPoints, notebookReview } from '../../src/correction/domain/notebookReview.ts';
import type { CorrectionArchiveSnapshot } from '../../src/correction/domain/localCorrection.ts';

const question = { id: 'q', maxPoints: 4, label: 'Phase' };
const copy = { id: 'a', label: 'A', points: { q: 0 }, archivedCorrection: { rootId: 'v', id: 'v', manualQuestions: ['q'] } };
const row = { criterionId: 'q', points: 2, rationale: 'Métaphase', pageNumber: 2, subcriteria: [
  { subcriterionId: 'a', points: 1, maxPoints: 2, rationale: 'Alignement' },
  { subcriterionId: 'b', points: 1, maxPoints: 2, rationale: '' },
] };
const snapshot = { rubric: { criteria: [question] }, proposal: { criteria: [row] }, review: [row] } as unknown as CorrectionArchiveSnapshot;

test('le filtre distingue un zéro, une note absente et le maximum', () => {
  expect(lostPoints(copy, question)).toBe(true);
  expect(lostPoints({ ...copy, points: {} }, question)).toBe(false);
  expect(lostPoints({ ...copy, points: { q: 4 } }, question)).toBe(false);
});

test('la modification manuelle conserve la proposition initiale sans changer la note', () => {
  expect(notebookReview(snapshot, copy, question)).toMatchObject({
    edited: true, proposed: 2, maximum: 4, page: 2, explanation: 'Métaphase',
  });
  expect(copy.points.q).toBe(0);
});

test('les feuilles utilisent leurs propres justifications, sans copier celle du parent', () => {
  const child = { ...question, id: 'leaf', parent: question, subcriterionId: 'a' };
  expect(notebookReview(snapshot, copy, child)).toMatchObject({ explanation: 'Alignement', maximum: 2, page: 2 });
  expect(notebookReview(snapshot, copy, { ...child, subcriterionId: 'b' }).explanation).toBeUndefined();
  expect(notebookReview(snapshot, copy, { ...question, id: 'new' }).available).toBe(false);
});
