import { expect, it } from 'vitest';
import { addBonus } from '../../src/correction/domain/notebookBonus.ts';
import { searchScale } from '../../src/correction/domain/scaleSearch.ts';
import { createNotebook, reweightNotebook } from '../../src/correction/domain/voiceNotebook.ts';
import { readNotebookResults } from '../../src/correction/domain/voiceNotebookResults.ts';
import { scaleImpact } from '../../src/correction/domain/scaleImpact.ts';

const book = createNotebook('ds',['a','b','c'].map(id => ({ id,label:id,maxPoints:2 })));
book.copies = [[2,0,1],[1,1,1],[2,1.25,0],[1,0,0.5]].map(([a,b,c],i) =>
  ({id:String(i),label:'Copie '+i, points:{ a,b,c }}));
const options = { target:13.33,step:0.5,keepTotal:true,noLoss:false,keepRank:false };

it('matches exhaustive enumeration with ties, protected grades, non-divisible weights and score anchors', () => {
  const prior = reweightNotebook(book,new Map([['a',1.8],['b',2.2]]));
  for (const keepRank of [false,true]) for (const noLoss of [false,true]) for (const target of [8,11.42,14]) {
    const expected = [];
    for (let a=30;a<600;a+=50) for (let b=20;b<600-a;b+=50) {
      const values = [a/100,b/100,(600-a-b)/100];
      const impact = scaleImpact(prior,new Map(prior.questions.map((q,i) => [q.id,values[i]])));
      if (noLoss && impact.losses.length) continue;
      if (keepRank && impact.rows.some(x => impact.rows.some(y =>
        Math.sign(x.next-y.next) !== Math.sign(x.score-y.score)))) continue;
      expected.push({ error:Math.round(Math.abs(impact.after.average-target)*1e8), losses:impact.losses.length,
        count:values.filter((v,i) => v!==prior.questions[i].maxPoints).length,
        movement:Math.abs(a-180)+Math.abs(b-220)+Math.abs(400-a-b),
        gain:Math.max(0,...impact.rows.map(r => r.delta)) });
    }
    expected.sort((a,b) => a.error-b.error || a.losses-b.losses || a.count-b.count || a.movement-b.movement || a.gain-b.gain);
    const { best,done } = searchScale({ mode:'average', book:prior, options:{ ...options,target,keepRank,noLoss } });
    expect(done).toBe(true);
    const { error,losses,count,movement } = expected[0];
    expect({ error:Math.round(Math.abs(best!.average-target)*1e8), losses:best!.losses,count:best!.count,
      movement:best!.movement }).toEqual({ error,losses,count,movement });
    expect(best!.gain).toBeCloseTo(expected[0].gain);
  }
});

it('maximizes actual capped and uncapped scores across all cent allocations and freezes previous bonuses', () => {
  for (const capped of [true,false]) {
    const totals = Array.from({length:201},(_,k) => readNotebookResults(addBonus(book,'b',
      new Map([['a',k/100],['c',(200-k)/100]]),capped)).average!);
    const { best } = searchScale({ mode:'bonus', book, id:'b',capped });
    expect(best!.average).toBeCloseTo(Math.max(...totals)*20/6);
    expect(best!.values[1]).toBe(2);
    const first = addBonus(book,'b',new Map([['a',1],['c',1]]),capped);
    expect(searchScale({ mode:'bonus',book:first,id:'c',capped }).best?.values).toEqual([6,2,3]);
    const adjusted = searchScale({ mode:'average', book:first, options:{ ...options, keepTotal:false } }).best!;
    expect(adjusted.values[1]).toBe(2);
    expect(adjusted.values.reduce((a,b) => a+b)).toBe(8);
  }
});

it('supports variable totals, a provably unreachable goal and missing grades', () => {
  const sample = { ...book, questions:book.questions.slice(0,2), copies:[{id:'m',label:'M',points:{a:2,b:0}},
    {id:'p',label:'P',points:{a:0} as Record<string,number>}] };
  expect(searchScale({ mode:'average',book:sample,options:{ ...options,keepTotal:false,target:12 } }).best)
    .toMatchObject({ average:12,values:[3,2] });
  expect(searchScale({ mode:'average',book:sample,options:{ ...options,target:11 } }).best)
    .toMatchObject({ average:10,count:0 });
  expect(() => searchScale({ mode:'average',book:{ ...book,copies:[] },options })).toThrow();
});

it('respects saturated copies and shared headroom across three bonus recipients', () => {
  const small = createNotebook('ds',[0.07,1,1,1].map((maxPoints,i) => ({id:String(i),label:String(i),maxPoints})));
  small.copies = [[0.07,1,1,1],[0.06,0.99,1,1],[0,0.5,0.7,0.91],[0,1,0.4,0.2]]
    .map((row,i) => ({id:String(i),label:String(i),points:Object.fromEntries(row.entries())}));
  let maximum = 0;
  for (let a=0;a<=7;a++) for (let b=0;b<=7-a;b++) {
    const next = addBonus(small,'0',new Map([['1',a/100],['2',b/100],['3',(7-a-b)/100]]));
    maximum = Math.max(maximum,readNotebookResults(next).average!);
  }
  const answer = searchScale({mode:'bonus',book:small,id:'0',capped:true});
  expect(answer.best!.average).toBeCloseTo(maximum*20/3.07);
});

it('preserves thousandth maxima, grades and the exact bonus budget', () => {
  const fine = createNotebook('ds',[0.007,1,1].map((maxPoints,i) => ({id:String(i),label:String(i),maxPoints})));
  fine.copies = [{id:'a',label:'A',points:{0:0.005,1:0.125,2:0.875}},
    {id:'b',label:'B',points:{0:0.007,1:0.375,2:0.625}}];
  const expected = Array.from({length:8},(_,k) => readNotebookResults(addBonus(fine,'0',
    new Map([['1',k/1000],['2',(7-k)/1000]]),false)).average!);
  const {best,done} = searchScale({mode:'bonus', book:fine, id:'0', capped:false});
  expect(done).toBe(true);
  expect(best!.average).toBeCloseTo(Math.max(...expected)*20/2.007);
  expect(best!.values[1]+best!.values[2]).toBeCloseTo(2.007);
});

it('includes the individual bonus in exhaustive proposals, without changing the reference maximum', () => {
  const personal = { ...book, individualBonusEnabled: true as const, copies: book.copies.map((copy,i) =>
    i === 0 ? { ...copy, individualBonusPoints: 0.875 } : copy) };
  const expected = Array.from({length:201},(_,k) => readNotebookResults(addBonus(personal,'b',
    new Map([['a',k/100],['c',(200-k)/100]]),true)).average!);
  const { best } = searchScale({ mode:'bonus', book:personal, id:'b', capped:true });
  expect(best!.average).toBeCloseTo(Math.max(...expected)*20/6);
  const average = searchScale({ mode:'average', book:personal, options }).best!;
  const impact = scaleImpact(personal, new Map(personal.questions.map((q,i) => [q.id,average.values[i]])));
  expect(average.average).toBeCloseTo(impact.after.average);
});
