import { notebookSections } from '../../src/correction/domain/notebookSections.ts';
import { workbookTargets, workbookCandidates } from '../../src/correction/domain/voiceNotebookWorkbook.ts';
import { expect, it } from 'vitest';
import { alignEmptyRoster, alignNotebookQuestions, editRoster, mergePendingNotebookExtension } from '../../src/correction/domain/notebookRoster.ts';
import { createNotebook, parseStoredNotebook, notebookQuestionNumberIssues, validQuestionNumbers, notebookPrompt, reweightNotebook, applyNotebookCommands } from '../../src/correction/domain/voiceNotebook.ts';
import { withNotebookProgress } from '../../src/correction/domain/voiceNotebookResults.ts';
import { createVoiceNotebookStorage } from '../../src/correction/adapters/storage/voiceNotebook.ts';
import { readExplicitNotebookScores, readExplicitNotebookRevision } from '../../src/correction/domain/voiceNotebookDictation.ts';

const questions = [{ id: 'a', label: 'A', maxPoints: 2, numero: '1.2' }, { id: 'b', label: 'B', maxPoints: 3, numero: '1.1' }];
function roster() {
  let index = 0;
  return editRoster(createNotebook('ds', questions), ' Lucie\r\n\n Inès ', () => String(++index));
}

it('keeps printed numbers on reload and uses them instead of position for explicit scores', () => {
  const book = parseStoredNotebook(JSON.parse(JSON.stringify(roster())), 'ds');
  expect(JSON.parse(notebookPrompt(book, 'test')).questions[0].numero).toBe('1.2');
  expect(readExplicitNotebookScores(book, '1,75 point pour la question 1.1.')).toEqual([
    { type: 'score', copyId: '1', questionId: 'b', points: 1.75 },
  ]);
  expect(readExplicitNotebookRevision(book, 'Pour Lucie, je mets deux points pour la question 1.2')).toBeNull();
  expect(readExplicitNotebookRevision(book, 'Pour la copie de Lucie, je mets deux points pour la question 1.2')?.[0]).toMatchObject({ questionId: 'a' });
  expect(readExplicitNotebookScores(book, '2 points pour la question 1')).toBeNull();
  expect(validQuestionNumbers([questions[0], questions[0]])).toBe(false);
  expect(validQuestionNumbers([{ ...questions[0], numero: '1.' }])).toBe(false);
});

it('keeps IDs, grades and active copy across reordering and rejects accidental data loss', () => {
  const book = roster();
  book.copies[0].points.a = 0;
  const next = editRoster(book, 'Inès\nLucie\nZoé', () => '3');
  expect(next.copies[1]).toBe(book.copies[0]);
  expect(next.activeCopyId).toBe('1');
  expect(next.revision).toBe(book.revision + 1);
  expect(() => editRoster(book, 'Inès', () => '3')).toThrow(/déjà notée/);
  expect(() => editRoster(book, 'Lucie\nlucie', () => '3')).toThrow(/existe déjà/);
  expect(alignEmptyRoster(book, questions.slice(1))).toBe(book);
  expect(alignEmptyRoster(roster(), questions.slice(1)).questions).toHaveLength(1);
});

it('matches printed numbers in existing workbooks and uses them in new headers', () => {
  const notebook = roster();
  const header = workbookCandidates([{ rows: new Map() }], notebook)[0].header;
  expect(header.columns.get(2)).toBe('Question 1.2');
  header.columns.set(2, 'Q1.1');
  header.columns.set(3, 'Q1.2');
  expect(workbookTargets(header, notebook).slice(1).map(item => item.suggested)).toEqual([3, 2]);
});

it('identifies the exact invalid or duplicate rows without changing accepted numbers', () => {
  const cases = [
    { ...questions[0], numero: '0' },
    { ...questions[1], numero: '1.2' },
    { ...questions[0], id: 'c', numero: '1.2' },
    { ...questions[0], id: 'd', numero: '7.1' },
  ];
  expect(notebookQuestionNumberIssues(cases).map(({ id, number, reason }) => [id, number, reason])).toEqual([
    ['a', '0', 'format'], ['b', '1.2', 'duplicate'], ['c', '1.2', 'duplicate'],
  ]);
  expect(validQuestionNumbers(cases)).toBe(false);
  expect(validQuestionNumbers(questions)).toBe(true);
});

it('extends a graded notebook without losing existing marks or the local adjustment', () => {
  const initial = roster();
  initial.copies[0].points = { a: 1, b: 2 };
  const book = reweightNotebook(initial, new Map([['a', 8]]));
  const extra = { id: 'c', label: 'C', maxPoints: 1.25, numero: '2' };
  const aligned = parseStoredNotebook(alignNotebookQuestions(book, [...questions, extra]), 'ds');
  expect(aligned.questions.map(q => q.maxPoints)).toEqual([8, 3, 1.25]);
  expect(aligned.sourceQuestions?.map(q => q.maxPoints)).toEqual([2, 3, 1.25]);
  expect(aligned.copies[0]).toMatchObject({ points: { a: 4, b: 2 }, scoreAnchors: { a: { maxPoints: 2, points: 1 } } });
  expect(aligned.copies[0].points).not.toHaveProperty('c');
  expect(alignNotebookQuestions(book, [questions[1], extra])).toBe(book);
});

it('saves the first new mark atomically from the prior stored revision', () => {
  const values = new Map<string, string>();
  const persistence = createVoiceNotebookStorage({
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: key => { values.delete(key); },
  });
  const old = roster();
  old.copies[0].points = { a: 1, b: 2 };
  persistence.save(old, null);
  const extended = alignNotebookQuestions(old, [...questions, { id: 'c', label: 'C', maxPoints: 1.25, numero: '2' }]);
  const edited = applyNotebookCommands(extended, {
    needsClarification: false, commands: [{ type: 'score', copyId: extended.copies[0].id, questionId: 'c', points: 0.75 }],
  });
  const next = mergePendingNotebookExtension(extended, withNotebookProgress(extended, edited), old.revision);
  persistence.save(next, old.revision);
  const saved = persistence.load(old.assignmentId)!;
  expect(saved.revision).toBe(old.revision + 1);
  expect(saved.copies[0].points).toEqual({ a: 1, b: 2, c: 0.75 });
  expect(saved.averageHistory?.map(entry => [entry.max, entry.completed])).toEqual([[5, 1], [6.25, 1]]);
});

it('distingue deux Q1 sans mélanger leurs points ni renuméroter Q5', () => {
  const questions = ['1', '1', '5'].map((numero, index) => ({
    id: String(index), numero, label: 'Phase', maxPoints: 1,
  }));
  const sections = notebookSections(questions, { '1': 0.5 });
  expect(sections.map(item => item.number)).toEqual(['1', '1 (2)', '5']);
  expect(sections.map(item => item.total)).toEqual([null, 0.5, null]);
  expect(questions[1].numero).toBe('1');
});
