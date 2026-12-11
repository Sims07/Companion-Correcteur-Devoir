import { describe, expect, it } from 'vitest';
import { addNotebookCopy, applyNotebookCommands, createNotebook } from '../../src/correction/domain/voiceNotebook.ts';

const setup = () => addNotebookCopy(createNotebook('test', [{ id: 'q1', label: 'Question 1', maxPoints: 3 }]), 'mia', 'Mia');
const score = (copyId: string, questionId: string, points: number) => ({ type: 'score', copyId, questionId, points });

describe('French dictation feedback', () => {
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
    expect(notebook.copies.map(copy => copy.points)).toEqual([{}]);
  });

  it('does not save contradictory responses claiming both success and a clarification', () => {
    const notebook = setup();
    expect(() => applyNotebookCommands(notebook, { needsClarification: false, clarificationReason: 'points_ambiguous',
      commands: [score('mia', 'q1', 2)] })).toThrow(/nombre de points est ambigu/);
    expect(notebook.copies[0].points).toEqual({});
  });
});
