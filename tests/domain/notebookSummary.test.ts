import { expect, it } from 'vitest';
import { gradingProgress, notebookSummary } from '../../src/correction/domain/notebookSummary.ts';
import { createNotebook } from '../../src/correction/domain/voiceNotebook.ts';

it('distinguishes blank, partial and finished copies, including a zero', () => {
  const book = createNotebook('ds', ['a', 'b'].map(id => ({ id, label: id, maxPoints: 5 })));
  expect(notebookSummary(book)).toMatchObject({ average: null, finished: false });
  book.activeCopyId = '2';
  book.copies = [{ id: '1', label: 'A', points: {} }, { id: '2', label: 'B', points: { a: 3 } },
    { id: '3', label: 'C', points: { a: 0, b: 0 } }];
  expect(notebookSummary(book)).toEqual({ average: 0, count: 3, completed: 1, incomplete: 1, active: 'B', max: 10, finished: false });
  expect(notebookSummary({ ...book, copies: book.copies.slice(2) }).finished).toBe(true);
});

it('tracks actual grades independently of Excel and reopens entry for a new copy', () => {
  const book = createNotebook('ds', ['a', 'b'].map(id => ({ id, label: id, maxPoints: 5 })));
  expect(gradingProgress(false)).toBe('rubric');
  expect(gradingProgress(true)).toBe('empty');
  expect(gradingProgress(true, notebookSummary(book))).toBe('empty');
  book.copies.push({ id: '1', label: 'A', points: {} });
  expect(gradingProgress(true, notebookSummary(book))).toBe('empty');
  book.copies[0].points.a = 0;
  expect(gradingProgress(true, notebookSummary(book))).toBe('entering');
  book.copies[0].points.b = 0;
  expect(gradingProgress(true, notebookSummary(book))).toBe('complete');
  book.copies.push({ id: '2', label: 'B', points: {} });
  expect(gradingProgress(true, notebookSummary(book))).toBe('entering');
});

it('counts pending imports once, preserves averages and distinguishes a regrade from a new copy', () => {
  const book = createNotebook('ds', [{ id: 'a', label: 'A', maxPoints: 5 }]);
  book.copies = [{ id: '1', label: 'Mia', points: { a: 3 },
    archivedCorrection: { id: 'v2', rootId: 'v1', manualQuestions: [] } }];
  const job = { assignmentId: 'ds', status: 'pending' } as const;
  const summary = notebookSummary(book, undefined, [job, { ...job, assignmentId: 'other' }, { ...job, status: 'completed' }]);
  expect(summary).toMatchObject({ count: 2, completed: 1, average: 3, finished: false });
  expect(gradingProgress(true, summary)).toBe('entering');
  expect(notebookSummary(book, undefined, [{ ...job, regradeOfCorrectionId: 'v2' }]))
    .toMatchObject({ count: 1, finished: false });
});
