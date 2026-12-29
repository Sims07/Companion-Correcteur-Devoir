import { unzipSync, strFromU8 } from 'fflate';
import { createGradebook } from '../../src/correction/adapters/workbook/createGradebook.ts';
import { expect, it } from 'vitest';
import { addNotebookCopy, applyNotebookCommands, createNotebook, notebookTotal, parseStoredNotebook, reweightNotebook } from '../../src/correction/domain/voiceNotebook.ts';
import { readExplicitNotebookScores } from '../../src/correction/domain/voiceNotebookDictation.ts';

const notebook = addNotebookCopy(addNotebookCopy(createNotebook('fixture', [
  { id: 'a', label: 'Partie A', maxPoints: 4 },
  { id: 'b', label: 'Partie B', maxPoints: 2 },
  { id: 'c', label: 'Partie C', maxPoints: 2 },
  { id: 'd', label: 'Partie D', maxPoints: 2 },
]), 'a', 'Camille'), 'b', 'Alix');

it('distinguishes a note separator from a decimal comma even when Whisper joins them', () => {
  const commands = readExplicitNotebookScores(notebook,
    'Pour Camille, 2 points pour la question 1,1,5 pour la question 2,1,75 pour la question 3 et 0,5 pour la question 4');
  const next = applyNotebookCommands(notebook, { needsClarification: false, commands });
  expect(next.activeCopyId).toBe('a');
  expect(next.copies[0].points).toEqual({ a: 2, b: 1.5, c: 1.75, d: 0.5 });
  expect(notebookTotal(next.copies[0])).toBe(5.75);
  expect(next.copies[1].points).toEqual({});
  expect(notebook.copies[0].points).toEqual({});
});

it('supports explicit decimal values with both punctuation conventions', () => {
  expect(readExplicitNotebookScores(notebook, '1,75 point pour la question 2 ; 1.5 point pour la question 3')).toEqual([
    { type: 'score', copyId: 'b', questionId: 'b', points: 1.75 },
    { type: 'score', copyId: 'b', questionId: 'c', points: 1.5 },
  ]);
});

it.each([
  '1.1 pour la question 1',
  '2 points pour la question 1,5 pour la question 2',
  '1,5 pour la question 2',
  'Pour Quelqu’un, 2 points pour la question 1',
  '2 points pour la question 1,1,55 pour la question 1',
  'Pour Camille, 2 points pour la question 1 et je passe à Alix',
])('does not silently infer an ambiguous or incomplete input: %s', text => {
  expect(readExplicitNotebookScores(notebook, text)).toBeNull();
});


it('preserves three places through dictation, entry, totals and reload', () => {
  const commands = readExplicitNotebookScores(notebook, '1,125 point pour la question 2 ; 0.333 point pour la question 3');
  const next = applyNotebookCommands(notebook, { needsClarification: false, commands });
  expect(next.copies[1].points).toEqual({ b: 1.125, c: 0.333 });
  expect(notebookTotal(next.copies[1])).toBe(1.458);
  const xml = strFromU8(unzipSync(createGradebook(next))['xl/worksheets/sheet1.xml']);
  expect(xml).toContain('<v>1.125</v>');
  expect(xml).toContain('<v>0.333</v>');
  expect(parseStoredNotebook(JSON.parse(JSON.stringify(next)), 'fixture')).toEqual(next);
  const scaled = reweightNotebook(next, new Map([['b', 1]]));
  expect(scaled.copies[1].points.b).toBe(0.563);
  expect(parseStoredNotebook(JSON.parse(JSON.stringify(scaled)), 'fixture')).toEqual(scaled);
  expect(reweightNotebook(scaled, new Map([['b', 2]])).copies[1].points.b).toBe(1.125);
});
