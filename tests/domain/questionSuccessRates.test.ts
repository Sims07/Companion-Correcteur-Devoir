import { expect, it } from 'vitest';
import { createNotebook } from '../../src/correction/domain/voiceNotebook.ts';
import { questionSuccessRates } from '../../src/correction/domain/voiceNotebookResults.ts';

it('reports earned points only for complete copies and leaves zero denominators unavailable', () => {
  const book = createNotebook('ds', [{ id: 'a', label: 'A', maxPoints: 4 }, { id: 'b', label: 'B', maxPoints: 0 }]);
  book.copies.push({ id: '1', label: 'A', points: { a: 4 } });
  expect(questionSuccessRates(book).map(item => item.percent)).toEqual([null, null]);
  book.copies.push({ id: '2', label: 'B', points: { a: 3, b: 0 } }, { id: '3', label: 'C', points: { a: 0, b: 0 } });
  expect(questionSuccessRates(book).map(item => item.percent)).toEqual([38, null]);
});
