import { describe, expect, it } from 'vitest';
import { addNotebookCopy, applyNotebookCommands, createNotebook, notebookPrompt, notebookTotal,
  parseStoredNotebook, selectNotebookCopy } from '../../src/correction/domain/voiceNotebook.ts';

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
    score('mia', 'q1', 4), score('mia', 'q1', -1), score('mia', 'q1', 1.234), score('mia', 'q1', Infinity),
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

  it.each([
    ['copy_missing', 'La copie n’a pas été identifiée'],
    ['copy_ambiguous', 'Plusieurs copies correspondent'],
    ['question_missing', 'La question n’a pas été identifiée'],
    ['question_ambiguous', 'Plusieurs questions correspondent'],
    ['points_missing', 'Aucun nombre de points n’a été identifié'],
    ['points_ambiguous', 'Le nombre de points est ambigu'],
    ['no_grade_command', 'Aucune consigne de notation n’a été reconnue'],
    ['other', 'La dictée n’a pas pu être interprétée'],
    ['<script>generated content</script>', 'La dictée n’a pas pu être interprétée'],
    [undefined, 'La dictée n’a pas pu être interprétée'],
  ])('returns a known French reason %s without applying any command', (clarificationReason, message) => {
    const notebook = setup();
    expect(() => applyNotebookCommands(notebook, { needsClarification: true, clarificationReason,
      commands: [score('mia', 'q1', 2)] })).toThrow(message);
    expect(notebook.copies.map(copy => copy.points)).toEqual([{}, {}]);
  });

  it('does not save contradictory responses claiming both success and a clarification', () => {
    const notebook = setup();
    expect(() => applyNotebookCommands(notebook, { needsClarification: false, clarificationReason: 'points_ambiguous',
      commands: [score('mia', 'q1', 2)] })).toThrow(/nombre de points est ambigu/);
    expect(notebook.copies[0].points).toEqual({});
  });

  it('sends only the rubric labels, allowed copies and voice text to interpretation', () => {
    const prompt = JSON.parse(notebookPrompt(apply([score('mia', 'q1', 2)]), 'question une, deux points'));
    expect(prompt).toEqual({
      copieActive: 'mia', copies: [{ id: 'mia', label: 'Mia' }, { id: 'noah', label: 'Noah' }],
      questions: questions.map((question, i) => ({ ...question, ordre: i + 1 })),
      dictee: 'question une, deux points',
    });
  });
});
