import { readExplicitNotebookScores } from '../../src/correction/domain/voiceNotebookDictation.ts';
import { notebookQuestions } from '../../src/correction/domain/notebookRoster.ts';
import { describe, expect, it } from 'vitest';
import { addNotebookCopy, applyNotebookCommands, createNotebook, notebookPrompt, notebookTotal,
  parseStoredNotebook, reweightNotebook, matchesNotebookSource, removeNotebookCopy, renameNotebookCopy, selectNotebookCopy } from '../../src/correction/domain/voiceNotebook.ts';

const questions = [{ id: 'q1', label: 'Question 1', maxPoints: 3 }, { id: 'q2', label: 'Question 2', maxPoints: 4 }];
const setup = () => selectNotebookCopy(addNotebookCopy(addNotebookCopy(createNotebook('test', questions), 'mia', 'Mia'), 'noah', 'Noah'), 'mia');
const score = (copyId: string, questionId: string, points: number) => ({ type: 'score', copyId, questionId, points });
const apply = (commands: unknown[], notebook = setup()) => applyNotebookCommands(notebook, { commands, needsClarification: false });

describe('teacher notes are atomic and independent from AI correction', () => {
  it('accepts multiple scores, replacement with no double attribution, and a switch in the same turn', () => {
    const notebook = setup();
    const next = apply([
      score('mia', 'q1', 1), score('mia', 'q2', 2), score('mia', 'q2', 2.5),
      { type: 'open', copyId: 'noah' }, score('noah', 'q1', 3), score('noah', 'q2', 0),
    ], notebook);
    expect(notebook.copies.map(copy => copy.points)).toEqual([{}, {}]);
    expect(next.copies.map(copy => copy.points)).toEqual([{ q1: 1, q2: 2.5 }, { q1: 3, q2: 0 }]);
    expect(next.copies.map(notebookTotal)).toEqual([3.5, 3]);
    expect(next.activeCopyId).toBe('noah');
    expect(next.revision).toBe(notebook.revision + 1);
    expect(apply([{ type: 'clear', copyId: 'noah', questionId: 'q2' }], next).copies[1].points).toEqual({ q1: 3 });
  });

  it.each([
    score('mia', 'q1', 4), score('mia', 'q1', -1), score('mia', 'q1', 1.2345), score('mia', 'q1', Infinity),
    score('noah', 'q1', 2), score('unknown', 'q1', 2), score('mia', 'unknown', 1), { type: 'delete', copyId: 'mia' },
    { type: 'score', copyId: 'mia', questionId: 'q1', points: '2' }, null,
  ])('does not partially commit before an invalid command: %j', invalid => {
    const notebook = setup();
    expect(() => apply([score('mia', 'q2', 1), invalid], notebook)).toThrow();
    expect(notebook.copies[0].points).toEqual({});
  });

  it('shows the specific question and French decimal max without saving any part of the batch', () => {
    const notebook = addNotebookCopy(createNotebook('test', [
      { id: 'one', label: 'Titre', maxPoints: 4 },
      { id: 'two', label: 'Légendes', maxPoints: 2.2 },
    ]), 'fictif', 'Copie fictive');
    expect(() => apply([score('fictif', 'one', 2), score('fictif', 'two', 3)], notebook)).toThrow(
      '« Légendes » : 3 points hors barème (maximum : 2,2 points). Aucune note modifiée.',
    );
    expect(notebook.copies[0].points).toEqual({});
  });

  it('rejects unclear or empty turns, duplicates, malformed snapshots and changed assignment IDs', () => {
    const notebook = setup();
    expect(() => applyNotebookCommands(notebook, { commands: [score('mia', 'q1', 2)], needsClarification: true })).toThrow(/Aucun point modifié/);
    expect(() => apply([])).toThrow(/Aucun point modifié/);
    expect(() => applyNotebookCommands(notebook, [])).toThrow(/lisibles/);
    expect(() => addNotebookCopy(notebook, 'other', ' MÍA ')).toThrow(/existe déjà/);
    expect(() => addNotebookCopy(notebook, 'other', ' ')).toThrow(/nom/);
    expect(() => selectNotebookCopy(notebook, 'absent')).toThrow();
    expect(() => createNotebook('test', [...questions, questions[0]])).toThrow(/barème/);
    expect(() => createNotebook('test', [{ ...questions[0], maxPoints: -2 }])).toThrow(/barème/);
    expect(parseStoredNotebook(notebook, 'test')).toEqual(notebook);
    expect(() => parseStoredNotebook(notebook, 'other')).toThrow();
    expect(() => parseStoredNotebook({ ...notebook, activeCopyId: 'absent' }, 'test')).toThrow();
    expect(() => parseStoredNotebook({ ...notebook, copies: [{ id: 'mia', label: 'Mia', points: { q1: 8 } }] }, 'test')).toThrow();
  });

  it('renames a copy by its stable id without changing scores, its position or active selection', () => {
    const before = apply([score('mia', 'q1', 0), score('mia', 'q2', 2.5)]);
    const after = renameNotebookCopy(before, 'mia', ' Mía Martin ');
    expect(after.copies).toEqual([{ ...before.copies[0], label: 'Mía Martin' }, before.copies[1]]);
    expect(before.copies[0].label).toBe('Mia');
    expect(after.activeCopyId).toBe('mia');
    expect(after.revision).toBe(before.revision + 1);
    expect(parseStoredNotebook(after, 'test')).toEqual(after);
    expect(renameNotebookCopy(after, 'mia', ' Mía Martin ')).toBe(after);
    expect(renameNotebookCopy(before, 'mia', 'Mía').copies[0].label).toBe('Mía');
    expect(() => renameNotebookCopy(before, 'mia', ' NOÁH ')).toThrow(/déjà utilisé/);
    expect(() => renameNotebookCopy(before, 'mia', ' ')).toThrow(/nom/);
    expect(() => renameNotebookCopy(before, 'unknown', 'Lina')).toThrow(/ne figure pas/);
  });

  it('removes just the requested copy and safely reselects or clears the active copy', () => {
    const before = apply([score('mia', 'q1', 1)]);
    const inactiveRemoved = removeNotebookCopy(before, 'noah');
    expect(inactiveRemoved.activeCopyId).toBe('mia');
    expect(inactiveRemoved.copies[0].points).toEqual({ q1: 1 });
    const removed = removeNotebookCopy(before, 'mia');
    expect(removed.copies.map(copy => copy.id)).toEqual(['noah']);
    expect(removed.activeCopyId).toBe('noah');
    expect(removed.revision).toBe(before.revision + 1);
    expect(before.copies).toHaveLength(2);
    expect(() => removeNotebookCopy(removed, 'mia')).toThrow(/ne figure pas/);
    const empty = removeNotebookCopy(removed, 'noah');
    expect(empty.copies).toEqual([]);
    expect(empty.activeCopyId).toBeNull();
    expect(parseStoredNotebook(empty, 'test')).toEqual(empty);
  });

  it('sends only the rubric labels, allowed copies and voice text to interpretation', () => {
    const prompt = JSON.parse(notebookPrompt(apply([score('mia', 'q1', 2)]), 'question une, deux points'));
    expect(prompt).toEqual({
      copieActive: 'mia', copies: [{ id: 'mia', label: 'Mia' }, { id: 'noah', label: 'Noah' }],
      questions: questions.map((question, i) => ({ ...question, ordre: i + 1, ligneVocale: String.fromCharCode(65+i) })),
      dictee: 'question une, deux points',
    });
  });
});

it('grades children of an imported group only once and keeps them after reweighting and reload', () => {
  const criteria = [
    { ...questions[0], title: 'Explication', description: '', questionNumber: '1', subcriteria: [
      { id: 'a', title: 'Observation', description: '', maxPoints: 1, questionNumber: '1a' },
      { id: 'b', title: 'Justification', description: '', maxPoints: 2 },
    ] },
    { ...questions[1], title: 'Conclusion', description: '' },
  ];
  const leaves = notebookQuestions(criteria);
  expect(leaves.map(q => q.numero)).toEqual(['1a', '1.2', '2']);
  expect(leaves.map(q => q.parent?.id)).toEqual(['q1', 'q1', undefined]);
  const book = addNotebookCopy(createNotebook('test', leaves), 'mia', 'Mia');
  const commands = readExplicitNotebookScores(book, '1 point pour la question 1A et 1,5 point pour la question 1.2');
  expect(commands).toEqual([score('mia', leaves[0].id, 1), score('mia', leaves[1].id, 1.5)]);
  const next = apply(commands!, book);
  expect(notebookTotal(next.copies[0])).toBe(2.5);
  expect(() => apply([score('mia', 'q1', 2)], next)).toThrow();
  expect(matchesNotebookSource(next, notebookQuestions(criteria, next))).toBe(true);
  const adjusted = reweightNotebook(next, new Map([[leaves[1].id, 4]]));
  expect(parseStoredNotebook(JSON.parse(JSON.stringify(adjusted)), 'test')).toEqual(adjusted);
  expect(notebookTotal(adjusted.copies[0])).toBe(4);
  const legacy = addNotebookCopy(createNotebook('test', notebookQuestions(
    criteria.map(row => ({ ...row, subcriteria: undefined })))), 'mia', 'Mia');
  const legacyScored = apply([score('mia', 'q1', 2)], legacy);
  expect(notebookQuestions(criteria, legacyScored)).toEqual(legacyScored.questions);
});
