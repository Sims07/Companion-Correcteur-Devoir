import type { Notebook } from './voiceNotebook.ts';
import { readNotebookResults } from './voiceNotebookResults.ts';

export function questionInsights(book: Notebook) {
  const { rows } = readNotebookResults(book.bonus?.capped ? { ...book, bonus: { ...book.bonus, capped: false } } : book);
  return book.questions.map((question, index) => {
    const { id, maxPoints } = question;
    const scores = rows.flatMap(({ total }, i) => {
      if (total === null || maxPoints <= 0) return [];
      const points = book.copies[i].points[id];
      return [{ points, rest: Math.round((total - points) * 1000) }];
    }).sort((a,b) => b.rest - a.rest);
    const cutoff = scores[Math.ceil(scores.length / 4) - 1]?.rest;
    const top = scores.length < 4 ? [] : scores.filter(s => s.rest >= cutoff);
    const rate = (group: typeof scores) => group.length ?
      Math.round(100 * group.reduce((sum,s) => sum + s.points, 0) / group.length / maxPoints) : null;
    const average = rate(scores);
    const upper = top.length === scores.length ? null : rate(top);
    const flagged = scores.length >= 8 && average !== null && average <= 40 && upper !== null && upper <= 50;
    return { question, index, average, upper, count:top.length, flagged };
  });
}

// Distribute integer cents by largest remainder. Keep zero-weight questions out.
export function redistribute(book: Notebook, index: number, neutralize: boolean) {
  const scale = book.questions.some(q => Math.round(q.maxPoints * 100) / 100 !== q.maxPoints) ? 1000 : 100;
  const cents = book.questions.map(q => Math.round(q.maxPoints * scale));
  const others = cents.flatMap((weight,i) => weight && i !== index ? [{ i, weight }] : []);
  const total = others.reduce((sum,o) => sum + o.weight, 0);
  const freed = neutralize ? cents[index] : Math.floor(cents[index] / 2);
  if (!total || !freed) return null;
  cents[index] -= freed;
  let left = freed;
  for (const { i, weight } of others) {
    const share = Math.floor(weight * freed / total);
    cents[i] += share;
    left -= share;
  }
  others.sort((a,b) => (b.weight * freed % total) - (a.weight * freed % total));
  for (const { i } of others.slice(0,left)) cents[i]++;
  return cents.some(value => value > 10000 * scale) ? null : cents.map(value => value / scale);
}
