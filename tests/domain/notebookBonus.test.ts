import { questionInsights } from '../../src/correction/domain/questionInsights.ts';
import { expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { createGradebook } from '../../src/correction/adapters/workbook/createGradebook.ts';
import { addBonus, bonusPdfSummary, setBonusCap, suggestBonus, undoBonus } from '../../src/correction/domain/notebookBonus.ts';
import { createNotebook, parseStoredNotebook, reweightNotebook } from '../../src/correction/domain/voiceNotebook.ts';
import { readNotebookResults, withNotebookProgress } from '../../src/correction/domain/voiceNotebookResults.ts';
import { findScenarios } from '../../src/correction/domain/targetAverage.ts';

const book = createNotebook('ds',[2,5,5,4,4].map((maxPoints,i) => ({ id:String(i), label:'Q'+(i+1), maxPoints })));
book.copies = [[2,5,5,4,4],[1,5,5,3,2],[0,2.5,2.5,2,2],[0,0,0,2,2],[1]]
  .map((scores,i) => ({ id:String(i), label:'Copie '+i, points:Object.fromEntries(scores.entries()) }));
const proposed = suggestBonus(book,'0');
const first = addBonus(book,'0',proposed);
const totals = (b: typeof book) => readNotebookResults(b).rows.map(r => r.total);

it('keeps partial credit and incomplete copies, splits the full maximum across the best rates', () => {
  expect(Object.fromEntries(proposed)).toEqual({ 3:1, 1:1, 2:0, 4:0 });
  expect(totals(first)).toEqual([20,17.75,10,4.5,null]);
  expect(questionInsights(first)).toEqual(questionInsights(setBonusCap(first,false)));
  expect(totals(setBonusCap(first,false))).toEqual([22,17.75,10,4.5,null]);
  expect(totals(book)).toEqual([20,16,9,4,null]);
  expect(first.copies.map(c => c.points[0])).toEqual([2,1,0,0,1]);
});

it('round trips stacked bonuses, above-scale averages, manual shares and undo without drift', () => {
  const single = { ...book, copies:book.copies.slice(0,1) };
  const one = withNotebookProgress(single,addBonus(single,'0',new Map([['1',0.01],['2',1.99]]),false));
  const two = withNotebookProgress(one,addBonus(one,'3',suggestBonus(one,'3')));
  const saved = parseStoredNotebook(JSON.parse(JSON.stringify(two)),'ds');
  expect(saved.averageHistory).toEqual(two.averageHistory);
  expect(readNotebookResults(saved)).toMatchObject({ max:20,average:26 });
  expect(totals(undoBonus(saved))).toEqual([22]);
  expect(undoBonus(undoBonus(saved)).copies[0].points).toEqual(single.copies[0].points);
  expect(() => parseStoredNotebook({ ...two, bonus:{ capped:true, steps:[] } },'ds')).toThrow();
});

it('blocks invalid transfers and protects the bonus in average searches', () => {
  for (const [id,v] of [['1',1],['0',2],['1',-1],['1',2.001],['1',NaN]] as const)
    expect(() => addBonus(book,'0',new Map([[id,v]]))).toThrow();
  expect(() => reweightNotebook(first,new Map([['0',1],['1',7]]))).toThrow();
  const scenarios = findScenarios(first,{ target:14,step:0.25,keepTotal:false,noLoss:false,keepRank:false });
  expect(scenarios.length).toBeGreaterThan(0);
  for (const scenario of scenarios) {
    expect(scenario.values[0]).toBe(2);
    expect(scenario.values.reduce((a,b) => a+b)).toBe(22);
  }
});

it('exports capped scores, original scale and bonus labels', () => {
  const sheet = strFromU8(unzipSync(createGradebook(first))['xl/worksheets/sheet1.xml']);
  expect(sheet).toContain('Bonus · Q1 / 2');
  expect(sheet).toContain('Total / 20');
  expect(sheet).toContain('r="G2"><v>20</v>');
  expect(bonusPdfSummary(first,first.copies[0])).toMatchObject({
    score:20,maximum:20,bonusSummary:expect.stringContaining('plafonné à 20'),
  });
  expect(bonusPdfSummary(first,first.copies[4])).toBeUndefined();
});

it('protects every acquired point across repeated transfers and restores the current scale', () => {
  const prior = reweightNotebook(book,new Map([['1',4.99],['2',5.01]]));
  const one = addBonus(prior,'0',new Map([['1',1],['2',1]]),false);
  const two = addBonus(one,'1',suggestBonus(one,'1'));
  expect(two.copies.map(c => c.points[1])).toEqual(one.copies.map(c => c.points[1]));
  expect(totals(two).every((score,i) => score === null || score >= totals(one)[i]!)).toBe(true);
  expect(undoBonus(undoBonus(two)).copies.map(c => c.points)).toEqual(prior.copies.map(c => c.points));
});
