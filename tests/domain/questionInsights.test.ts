import { expect, it } from 'vitest';
import { createNotebook, parseStoredNotebook, reweightNotebook } from '../../src/correction/domain/voiceNotebook.ts';
import { questionInsights, redistribute } from '../../src/correction/domain/questionInsights.ts';

const book = createNotebook('ds', ['a','b','c'].map(id => ({ id, label:id, maxPoints:5 })));
book.copies = [5,4,4,3,2,1,1,0].map((b,i) => ({ id:String(i), label:'Élève '+i, points:{ a:i === 7 ? 5 : 1, b, c:1 } }));
book.copies.push({id:'partial',label:'Partial',points:{ a:5 }});

it('excludes the question itself and incomplete copies, including ties at the cutoff', () => {
  expect(questionInsights(book)[0]).toMatchObject({ average:30, upper:20, count:3, flagged:true });
  expect(questionInsights({...book,copies:book.copies.slice(0,7)})[0].flagged).toBe(false);
  expect(questionInsights({...book,copies:book.copies.slice(0,3)})[0].upper).toBeNull();
});

it('neutralizes without destroying awarded ratios, including after reload', () => {
  const values = redistribute(book,0,true)!;
  expect(values).toEqual([0,7.5,7.5]);
  const next = reweightNotebook(book,new Map(book.questions.map((q,i) => [q.id,values[i]])));
  expect(next.copies[0].points.a).toBe(0);
  const restored = reweightNotebook(parseStoredNotebook(next,'ds'),new Map(book.questions.map(q => [q.id,5])));
  expect(restored.copies.map(c => c.points)).toEqual(book.copies.map(c => c.points));
  expect(redistribute(book,0,false)).toEqual([2.5,6.25,6.25]);
  expect(redistribute({...book,questions:book.questions.slice(0,1)},0,true)).toBeNull();
});
