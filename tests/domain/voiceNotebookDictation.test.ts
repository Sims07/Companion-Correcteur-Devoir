import { describe, expect, it } from 'vitest';
import { addNotebookCopy, createNotebook } from '../../src/correction/domain/voiceNotebook.ts';
import { resolveNotebookDictation } from '../../src/correction/domain/voiceNotebookAutoApply.ts';

const notebook = addNotebookCopy(addNotebookCopy(createNotebook('test', [
  { id: 'q1', label: 'Partie A', maxPoints: 5 }, { id: 'q2', label: 'Partie B', maxPoints: 5 },
]), 'a', 'Alix'), 'b', 'Mia');

describe('dictée appliquée directement', () => {
  it('distinguishes saved zero from missing marks and reports only changes across copies', () => {
    const turn = resolveNotebookDictation(notebook, { needsClarification: false, commands: [
      { type: 'score', copyId: 'b', questionId: 'q1', points: 0 },
      { type: 'open', copyId: 'a' },
      { type: 'score', copyId: 'a', questionId: 'q2', points: 1.75 },
    ] });
    expect(turn.written).toEqual([
      { copyId: 'a', questionId: 'q2', points: 1.75 },
      { copyId: 'b', questionId: 'q1', points: 0 },
    ]);
    expect(turn.affected).toEqual(['b', 'a']);
    expect(turn.next.copies[1].points).toEqual({ q1: 0 });
    expect(notebook.copies[1].points).toEqual({});
    const repeated = resolveNotebookDictation(turn.next, { needsClarification: false,
      commands: [{ type: 'score', copyId: 'a', questionId: 'q2', points: 1.75 }] });
    expect(repeated.written).toEqual([]);
  });

  it('does not auto-apply ambiguous, invalid, or erasing replies even with a valid command alongside', () => {
    const valid = { type: 'score', copyId: 'b', questionId: 'q1', points: 3 };
    const accepted = resolveNotebookDictation(notebook, { needsClarification: false, commands: [valid] });
    for (const input of [
      { needsClarification: true, commands: [valid] },
      { needsClarification: false, commands: [valid, { ...valid, questionId: 'q2', points: -1 }] },
      { needsClarification: false, commands: [valid, { ...valid, questionId: 'q2', points: 8 }, { ...valid, questionId: 'unknown' }] },
      { needsClarification: false, commands: [valid, { ...valid, copyId: 'a' }] },
      { needsClarification: false, commands: [valid, { ...valid, type: 'clear' }] },
    ]) {
      expect(() => resolveNotebookDictation(accepted.next, input)).toThrow();
      expect(accepted.next.copies[1].points).toEqual({ q1: 3 });
    }
  });
  it('saves three valid marks and retains the old fourth score when the new one exceeds the rubric', () => {
    const questions = [4, 2, 2, 2].map((maxPoints, i) => ({ id: `q${i + 1}`, label: i === 3 ? 'Compréhension' : `Question ${i + 1}`, maxPoints }));
    const empty = addNotebookCopy(createNotebook('test4', questions), 'fiction', 'Copie fictive');
    const score = (questionId: string, points: number) => ({ type: 'score', copyId: 'fiction', questionId, points });
    const turn = (before: typeof empty, commands: ReturnType<typeof score>[]) =>
      resolveNotebookDictation(before, { needsClarification: false, commands });
    const previous = turn(empty, [score('q4', 1)]).next;
    const result = turn(previous, [score('q1', 3), score('q2', 0), score('q3', 1.75), score('q4', 2), score('q4', 4)]);
    expect(result.next.copies[0].points).toEqual({ q1: 3, q2: 0, q3: 1.75, q4: 1 });
    expect(previous.copies[0].points).toEqual({ q4: 1 });
    expect(result.next.revision).toBe(previous.revision + 1);
    expect(result.written.map(point => point.questionId)).toEqual(['q1', 'q2', 'q3']);
    expect(result.rejected).toEqual([{ copyId: 'fiction', copyLabel: 'Copie fictive', questionId: 'q4', maxPoints: 2,
      description: '« Compréhension » : 4 points hors barème (maximum : 2 points).' }]);
    const rejectedOnly = turn(empty, [score('q4', 4)]);
    expect(rejectedOnly.next).toBe(empty);
    expect(rejectedOnly.next.copies[0].points).toEqual({});
    expect(rejectedOnly.written).toEqual([]);
  });

});
