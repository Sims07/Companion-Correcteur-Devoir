import { expect, it } from 'vitest';
import { createNotebook } from '../../src/correction/domain/voiceNotebook.ts';
import { findScenarios } from '../../src/correction/domain/targetAverage.ts';
import { scaleImpact } from '../../src/correction/domain/scaleImpact.ts';

const book = createNotebook('ds',['a','b','c','d'].map(id => ({id,label:id,maxPoints:5})));
book.copies = [[3,1,3,1],[5,2,1,0],[5,2,5,0],[5,1,5,2],[4,3,5,0],[3,0,5,0],[4,2,4,3],[4,2,1,3]]
  .map(([a,b,c,d],i) => ({id:String(i),label:'Copie '+i,points:{a,b,c,d}}));
const options = { target:11,step:0.25,keepTotal:true,noLoss:true,keepRank:false };

it('finds an exact two-question solution and rejects the transfer that penalizes H', () => {
  const results = findScenarios(book,options);
  expect(results[0]).toMatchObject({ average:11, count:2, losses:0, values:[6,4,5,5] });
  for (const result of results) {
    expect(result.values.reduce((a,b) => a+b)).toBe(20);
    const preview = scaleImpact(book,new Map(book.questions.map((q,i) => [q.id,result.values[i]])));
    expect(preview.losses).toHaveLength(0);
    expect(preview.after.average).toBe(result.average);
  }
  expect(findScenarios(book,{...options,target:9})).toEqual([]);
  expect(findScenarios(book,{...options,target:10.5})).toEqual([]);
  expect(findScenarios({...book,copies:[]},options)).toEqual([]);
});

it('preserves ties when requested and reports actual attainable averages', () => {
  const tied = {...book,copies:[{id:'a',label:'A',points:{a:5,b:0,c:1,d:1}},
    {id:'b',label:'B',points:{a:0,b:5,c:1,d:1}}]};
  const results = findScenarios(tied,{...options,keepRank:true,keepTotal:false,target:19});
  expect(results.length).toBeGreaterThan(0);
  for (const r of results) {
    expect(r.values[0]).toBe(r.values[1]);
    expect(r.average).toBeLessThan(19);
  }
});
