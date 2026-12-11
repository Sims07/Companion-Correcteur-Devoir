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
      { needsClarification: false, commands: [valid, { ...valid, questionId: 'q2', points: 8 }] },
      { needsClarification: false, commands: [valid, { ...valid, copyId: 'a' }] },
      { needsClarification: false, commands: [valid, { ...valid, type: 'clear' }] },
    ]) {
      expect(() => resolveNotebookDictation(accepted.next, input)).toThrow();
      expect(accepted.next.copies[1].points).toEqual({ q1: 3 });
    }
  });
});
