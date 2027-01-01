import { configureIndividualBonus, enterIndividualBonus } from "../../../src/correction/domain/individualBonus.ts";
import { describe, expect, it } from 'vitest';
import type { LocalCorrection } from '../../../src/correction/domain/localCorrection.ts';
import { notebookQuestions } from '../../../src/correction/domain/notebookRoster.ts';
import { projectNotebookCorrections } from '../../../src/correction/domain/notebookArchivedCorrections.ts';
import { addNotebookCopy, applyNotebookCommands, createNotebook, parseStoredNotebook, removeNotebookCopy, reweightNotebook } from '../../../src/correction/domain/voiceNotebook.ts';
import { readNotebookResults } from '../../../src/correction/domain/voiceNotebookResults.ts';
import { finalGradeKey, planWorkbookWrites, workbookHeaders } from '../../../src/correction/domain/voiceNotebookWorkbook.ts';

const questions = [{ id: 'q1', label: 'Question 1', maxPoints: 4 }];
const archive = (id: string, teacherPoints: number, previousCorrectionId?: string, label = 'Mia'): LocalCorrection => ({
  id, label, rubricTitle: 'Exercice', rubricFingerprint: 'synthetic', createdAt: '2026-12-16T08:00:00Z',
  updatedAt: '2026-12-16T11:00:00Z', assignmentId: 'devoir', previousCorrectionId,
  snapshot: {
    assignmentTitle: 'Exercice', question: 'Un sujet', rubric: { title: 'Exercice',
      criteria: [{ id: 'q1', title: 'Question 1', description: 'Un attendu', maxPoints: 4 }] },
    proposal: { summary: '', criteria: [], questionsForTeacher: [], finalScore: 0 },
    review: [{ criterionId: 'q1', points: 0, teacherPoints, teacherComment: '', evidence: '', rationale: '',
      confidence: 'high', decision: 'adjusted' }],
    teacherQuestions: '', images: [], subjectImages: [], transcription: null, subjectTranscription: null,
    correctionMode: 'integrated', maximumPoints: 4,
  },
});
const fresh = () => createNotebook('devoir', questions);
const score = (copyId: string, points: number) => ({ needsClarification: false, commands: [{ type: 'score', copyId, questionId: 'q1', points }] });

describe('validated copy projection', () => {
  it('uses the latest validated version on the same row, preserves a genuine zero, and keeps the archive immutable', () => {
    const first = archive('original', 2);
    const later = archive('revision', 3, first.id);
    const pending = { ...archive('draft', 4, later.id), snapshot: undefined };
    const source = structuredClone([first, later, pending]);
    const initial = projectNotebookCorrections(fresh(), questions, [first]).notebook;
    const projected = projectNotebookCorrections(initial, questions, [first, later, pending]).notebook;
    expect(projected.copies).toMatchObject([{ id: initial.copies[0].id, archivedCorrection: { id: 'revision' }, points: { q1: 3 } }]);
    expect(readNotebookResults(projectNotebookCorrections(fresh(), questions, [archive('zero', 0)]).notebook).average).toBe(0);
    expect(projectNotebookCorrections(projected, questions, [first, later]).notebook).toBe(projected);
    expect([first, later, pending]).toEqual(source);
  });

  it('retains existing marks and explicit teacher overrides on a later correction, across reload', () => {
    let book = addNotebookCopy(fresh(), 'manual-mia', 'Mia');
    book = applyNotebookCommands(book, score('manual-mia', 1));
    const first = archive('original', 2);
    let joined = projectNotebookCorrections(book, questions, [first]).notebook;
    expect(joined.copies).toMatchObject([{ id: 'manual-mia', points: { q1: 1 }, archivedCorrection: { manualQuestions: ['q1'] } }]);
    joined = parseStoredNotebook(joined, 'devoir');
    const later = archive('revision', 3, first.id);
    expect(projectNotebookCorrections(joined, questions, [first, later]).notebook.copies[0].points.q1).toBe(1);

    const automatic = projectNotebookCorrections(fresh(), questions, [first]).notebook;
    const cleared = applyNotebookCommands(automatic, { needsClarification: false, commands: [{ type: 'clear', copyId: automatic.copies[0].id, questionId: 'q1' }] });
    expect(projectNotebookCorrections(parseStoredNotebook(cleared, 'devoir'), questions, [first, later]).notebook.copies[0].points).toEqual({});
  });

  it('reweights and exports validated notes under the current notebook scale without rewriting the archive', () => {
    const first = archive('original', 2);
    const book = projectNotebookCorrections(fresh(), questions, [first]).notebook;
    const adjusted = reweightNotebook(book, new Map([['q1', 8]]));
    const later = archive('revised', 3, first.id);
    const projected = parseStoredNotebook(projectNotebookCorrections(adjusted, questions, [first, later]).notebook, 'devoir');
    expect(projectNotebookCorrections(reweightNotebook(fresh(), new Map([['q1', 8]])), questions, [first]).notebook.copies[0].points.q1).toBe(4);
    expect(projected.copies[0].points.q1).toBe(6);
    expect(readNotebookResults(projected).average).toBe(6);
    const table = { rows: new Map([[1, new Map([[1, 'Élève'], [2, 'Question 1'], [3, 'Total sur 8']])], [2, new Map([[1, 'Mia']])]]) };
    const header = workbookHeaders(table)[0];
    const plan = planWorkbookWrites(table, header, projected, { 'q:q1': 2, [finalGradeKey]: 3 });
    expect(plan.writes).toEqual([{ row: 2, column: 2, points: 6 }, { row: 2, column: 3, points: 6 }]);
    expect(first.snapshot?.review[0].teacherPoints).toBe(2);
  });

  it('never pairs homonyms and does not restore a row explicitly removed from this notebook', () => {
    const initial = addNotebookCopy(fresh(), 'manual-mia', 'Mia');
    const copies = [archive('copy-a', 1), archive('copy-b', 2)];
    const incoming = projectNotebookCorrections(initial, questions, copies).notebook;
    expect(incoming.copies).toHaveLength(3);
    expect(incoming.copies.find(copy => copy.id === 'manual-mia')?.points).toEqual({});
    const removed = parseStoredNotebook(removeNotebookCopy(incoming, 'archive:copy-a'), 'devoir');
    expect(projectNotebookCorrections(removed, questions, copies).notebook.copies.map(copy => copy.id)).not.toContain('archive:copy-a');
  });

  it('does not silently align a different archived rubric', () => {
    const copy = archive('original', 2);
    copy.snapshot!.rubric.criteria[0].maxPoints = 8;
    const book = fresh();
    expect(projectNotebookCorrections(book, questions, [copy])).toEqual({ notebook: book, notImported: 1 });
    expect(projectNotebookCorrections(book, questions, [{ ...archive('other', 3), assignmentId: 'other' }])).toEqual({ notebook: book, notImported: 0 });
  });
});

it('ne laisse vide que la partie manuelle explicitement exclue, sans inventer de zéro', () => {
  const criteria = [...questions, { id: 'q2', label: 'Schéma', maxPoints: 2 }];
  const original = archive('bio', 0);
  original.snapshot!.rubric.criteria.push({ id: 'q2', title: 'Schéma', description: '', maxPoints: 2 });
  const project = () => projectNotebookCorrections(createNotebook('devoir', criteria), criteria, [original]);
  expect(project().notImported).toBe(1);
  original.snapshot!.notebookTextOnly = true;
  const book = project().notebook;
  expect(book.copies[0].points).toEqual({ q1: 0 });
  expect(readNotebookResults(book).average).toBeNull();
  original.snapshot!.rubric.criteria[1].analysisMode = 'text';
  expect(project().notImported).toBe(1);
});

it('projects only archive children whose scale and sum match the validated parent', () => {
  const saved = archive('detailed', 3);
  const snapshot = saved.snapshot!;
  const criterion = snapshot.rubric.criteria[0];
  criterion.subcriteria = [
    { id: 'a', title: 'Observation', description: '', maxPoints: 2 },
    { id: 'b', title: 'Explication', description: '', maxPoints: 2 },
  ];
  snapshot.review[0].subcriteria = criterion.subcriteria.map((row, i) => ({
    subcriterionId: row.id, title: row.title, points: i + 1, maxPoints: row.maxPoints, evidence: '',
  }));
  const leaves = notebookQuestions(snapshot.rubric.criteria);
  const book = createNotebook('devoir', leaves);
  expect(projectNotebookCorrections(book, leaves, [saved]).notebook.copies[0].points)
    .toEqual({ [leaves[0].id]: 1, [leaves[1].id]: 2 });
  snapshot.review[0].teacherPoints = 2;
  expect(projectNotebookCorrections(book, leaves, [saved])).toEqual({ notebook: book, notImported: 1 });
  snapshot.review[0].teacherPoints = 3;
  criterion.maxPoints = 5;
  expect(projectNotebookCorrections(book, leaves, [saved])).toEqual({ notebook: book, notImported: 1 });
});

it('retains the old marks as partial when a question is added, then projects the full regraded result', () => {
  const old = archive('original', 2);
  const extended = [...questions, { id: 'q2', label: 'Question 2', maxPoints: 2 }];
  const book = projectNotebookCorrections(createNotebook('devoir', extended), extended, [old]).notebook;
  expect(book.copies[0].points).toEqual({ q1: 2 });
  expect(readNotebookResults(book).average).toBeNull();

  const later = archive('revision', 3, old.id);
  later.snapshot!.rubric.criteria.push({ id: 'q2', title: 'Question 2', description: '', maxPoints: 2 });
  later.snapshot!.review.push({ ...later.snapshot!.review[0], criterionId: 'q2', teacherPoints: 1 });
  const result = projectNotebookCorrections(book, extended, [old, later]).notebook;
  expect(result.copies).toMatchObject([{ id: book.copies[0].id, points: { q1: 3, q2: 1 } }]);
  expect(readNotebookResults(result).average).toBe(4);
});

it('preserves the manually granted individual bonus when the AI correction is validated again', () => {
  const first = archive('original', 2);
  const book = projectNotebookCorrections(configureIndividualBonus(fresh(), true), questions, [first]).notebook;
  const personal = enterIndividualBonus(book, book.copies[0].id, 0.5);
  const projected = projectNotebookCorrections(parseStoredNotebook(personal, 'devoir'), questions, [first, archive('next', 3, first.id)]).notebook;
  expect(projected.copies[0]).toMatchObject({ points: { q1: 3 }, individualBonusPoints: 0.5 });
  expect(readNotebookResults(projected).rows[0].total).toBe(3.5);
});
