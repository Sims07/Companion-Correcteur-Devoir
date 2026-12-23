import { expect, test } from 'vitest';
import { notebookSections } from '../../src/correction/domain/notebookSections.ts';

test('distingue deux Q1 sans mélanger leurs points ni renuméroter Q5', () => {
  const questions = ['1', '1', '5'].map((numero, index) => ({
    id: String(index), numero, label: 'Phase', maxPoints: 1,
  }));
  const sections = notebookSections(questions, { '1': 0.5 });
  expect(sections.map(item => item.number)).toEqual(['1', '1 (2)', '5']);
  expect(sections.map(item => item.total)).toEqual([null, 0.5, null]);
  expect(questions[1].numero).toBe('1');
});
