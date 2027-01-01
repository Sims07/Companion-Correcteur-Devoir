import { configureIndividualBonus, enterIndividualBonus } from "../../src/correction/domain/individualBonus.ts";
import { expect, it } from 'vitest';
import { applyNotebookCommands, createNotebook, parseStoredNotebook, removeNotebookCopy, reweightNotebook } from '../../src/correction/domain/voiceNotebook.ts';
import { addBonus, setBonusCap, undoBonus } from '../../src/correction/domain/notebookBonus.ts';
import { justificationTotal, readScaleJustificationSummary, recordScaleJustification, scaleJustificationLimit } from '../../src/correction/domain/scaleJustification.ts';
import { createVoiceNotebookStorage } from '../../src/correction/adapters/storage/voiceNotebook.ts';
import { alignNotebookQuestions } from '../../src/correction/domain/notebookRoster.ts';
import { readNotebookResults } from '../../src/correction/domain/voiceNotebookResults.ts';

const date = '2026-12-29T10:00:00.000Z';
const seed = () => {
  const notebook = createNotebook('exam', [{id:'a',label:'Mitose',maxPoints:4}, {id:'b',label:'Analyse',maxPoints:6}]);
  notebook.copies = [{id:'mia',label:'Mia',points:{a:4,b:6}}, {id:'noah',label:'Noah',points:{a:0}}, {id:'empty',label:'Sans note',points:{}}];
  return notebook;
};

it('records exact before/after marks, preserves blanks and zero, and survives local storage', () => {
  const before = seed();
  const preview = reweightNotebook(before, new Map([['a',2],['b',8]]));
  expect(preview.scaleJustifications).toBeUndefined();
  const after = recordScaleJustification(before, preview, date);
  const snapshot = after.scaleJustifications![0];
  expect(snapshot.questions.map(q => [q.before,q.after])).toEqual([[4,2],[6,8]]);
  expect(snapshot.copies).toEqual([{id:'mia',before:[4,6],after:[2,8]}, {id:'noah',before:[0,null],after:[0,null]}]);
  expect(justificationTotal(snapshot.copies[1].after,snapshot.after)).toBeNull();
  const saved = new Map<string,string>();
  const storage = createVoiceNotebookStorage({getItem:key=>saved.get(key)??null,setItem:(key,value)=>{saved.set(key,value);},removeItem:key=>{saved.delete(key);}});
  storage.save(before,null);
  storage.save(after,before.revision);
  expect(storage.load('exam')).toEqual(after);
  const edited = applyNotebookCommands({...after,activeCopyId:'mia'}, {needsClarification:false,commands:[{type:'score',copyId:'mia',questionId:'a',points:1}]});
  expect(edited.scaleJustifications![0].copies[0].after).toEqual([2,8]);
  const removed = removeNotebookCopy(edited,'mia');
  expect(parseStoredNotebook(removed,'exam').scaleJustifications![0].copies.map(c=>c.id)).toEqual(['noah']);
});

it('captures bonus, cap changes and removal using the actual official totals', () => {
  let book = seed();
  for (const adjust of [(b:typeof book)=>addBonus(b,'a',new Map([['b',4]])), (b:typeof book)=>setBonusCap(b,false), undoBonus]) {
    const next = recordScaleJustification(book,adjust(book),date);
    const snapshot = next.scaleJustifications!.at(-1)!;
    expect(justificationTotal(snapshot.copies[0].before,snapshot.before)?.final).toBe(readNotebookResults(book).rows[0].total);
    expect(justificationTotal(snapshot.copies[0].after,snapshot.after)?.final).toBe(readNotebookResults(next).rows[0].total);
    expect(parseStoredNotebook(next,'exam')).toEqual(next);
    book = next;
  }
  expect(book.scaleJustifications![0].questions[0].bonusAfter).toBe(true);
  expect(book.scaleJustifications![1].after.capped).toBe(false);
  expect(book.scaleJustifications![2].questions[0].bonusAfter).toBe(false);
});

it('keeps bounded validated history, never invents historical records, and rejects malformed persisted data', () => {
  let book = seed();
  expect(parseStoredNotebook(book,'exam').scaleJustifications).toBeUndefined();
  for (let i=0;i<scaleJustificationLimit+1;i++) {
    book=recordScaleJustification(book,reweightNotebook(book,new Map([['a',i+5]])),date);
  }
  expect(book.scaleJustifications).toHaveLength(scaleJustificationLimit);
  expect(book.scaleJustifications![0].questions[0].before).toBe(5);
  expect(() => parseStoredNotebook({...book,scaleJustifications:[{...book.scaleJustifications![0],copies:[{id:'mia',before:[999,0],after:[0,0]}]}]},'exam')).toThrow(/Justificatif/);
});

it('retains the initial notes and maxima across more adjustments than the retained step history', () => {
  let book = seed();
  for (let i=0;i<scaleJustificationLimit+3;i++) {
    book=recordScaleJustification(book,reweightNotebook(book,new Map([['a',i+5]])),date);
  }
  expect(book.scaleJustifications).toHaveLength(scaleJustificationLimit);
  const loaded = parseStoredNotebook(book,'exam');
  const summary = readScaleJustificationSummary(loaded)!;
  expect(summary.initialKnown).toBe(true);
  expect(summary.snapshot.questions.map(q=>[q.before,q.after])).toEqual([[4,12],[6,6]]);
  expect(summary.snapshot.copies).toEqual([{id:'mia',before:[4,6],after:[12,6]},{id:'noah',before:[0,null],after:[0,null]}]);
  expect(justificationTotal(summary.snapshot.copies[0].before,summary.snapshot.before)?.final).toBe(10);
  expect(justificationTotal(summary.snapshot.copies[0].after,summary.snapshot.after)?.final).toBe(18);
  expect(readScaleJustificationSummary(removeNotebookCopy(loaded,'mia'))!.snapshot.copies.map(c=>c.id)).toEqual(['noah']);
});

it('upgrades already recorded history without recomputing notes, and labels potentially truncated histories honestly', () => {
  let book = seed();
  book=recordScaleJustification(book,reweightNotebook(book,new Map([['a',8]])),date);
  book=recordScaleJustification(book,reweightNotebook(book,new Map([['a',10]])),date);
  delete book.scaleJustificationSummary;
  const legacy = parseStoredNotebook(book,'exam');
  const summary=readScaleJustificationSummary(legacy)!;
  expect(summary.initialKnown).toBe(true);
  expect(summary.snapshot.copies[0]).toEqual({id:'mia',before:[4,6],after:[10,6]});
  const next=recordScaleJustification(legacy,reweightNotebook(legacy,new Map([['a',12]])),date);
  expect(readScaleJustificationSummary(next)!.snapshot.copies[0]).toEqual({id:'mia',before:[4,6],after:[12,6]});
  for (let i=0;i<scaleJustificationLimit+1;i++) {
    book=recordScaleJustification(book,reweightNotebook(book,new Map([['a',i+13]])),date);
  }
  delete book.scaleJustificationSummary;
  expect(readScaleJustificationSummary(book)?.initialKnown).toBe(false);
  expect(readScaleJustificationSummary(book)?.snapshot.questions[0].before).toBe(13);
});

it('does not fabricate initial marks for new or previously blank copies, and preserves deleted marks as blank', () => {
  let book=seed();
  book=recordScaleJustification(book,reweightNotebook(book,new Map([['a',8]])),date);
  book={...book,copies:[...book.copies.map(c=>c.id==='mia'?{...c,points:{}}:c.id==='empty'?{...c,points:{a:2}}:c),
    {id:'new',label:'New',points:{a:1,b:2}}]};
  delete book.copies[0].scoreAnchors;
  book=recordScaleJustification(book,reweightNotebook(book,new Map([['a',12]])),date);
  const summary=readScaleJustificationSummary(book)!.snapshot;
  expect(summary.copies.find(c=>c.id==='mia')).toEqual({id:'mia',before:[4,6],after:[null,null]});
  expect(summary.copies.find(c=>c.id==='empty')).toEqual({id:'empty',before:[null,null],after:[3,null]});
  expect(summary.copies.find(c=>c.id==='new')).toEqual({id:'new',before:[null,null],after:[1.5,2]});
  expect(parseStoredNotebook(book,'exam')).toEqual(book);
});

it('captures cumulative bonus and uncapped totals and rejects a malformed persisted summary', () => {
  const before=seed();
  const first=recordScaleJustification(before,addBonus(before,'a',new Map([['b',4]])),date);
  const book=recordScaleJustification(first,setBonusCap(first,false),date);
  const snapshot=readScaleJustificationSummary(book)!.snapshot;
  expect(snapshot.before).toEqual({maximum:10,capped:false});
  expect(snapshot.after).toEqual({maximum:10,capped:false});
  expect(snapshot.questions[0]).toMatchObject({bonusBefore:false,bonusAfter:true});
  expect(justificationTotal(snapshot.copies[0].before,snapshot.before)).toEqual({raw:10,final:10});
  expect(justificationTotal(snapshot.copies[0].after,snapshot.after)).toEqual({raw:14,final:14});
  expect(()=>parseStoredNotebook({...book,scaleJustificationSummary:{...book.scaleJustificationSummary,initialKnown:'true'}},'exam')).toThrow(/Synthèse/);
});

it('does not present a structurally different historical rubric as an exact initial comparison', () => {
  const before=seed();
  const first=recordScaleJustification(before,reweightNotebook(before,new Map([['a',8]])),date);
  const extended=alignNotebookQuestions(first,[...before.questions,{id:'c',label:'Nouvelle question',maxPoints:2}]);
  const final=recordScaleJustification(extended,reweightNotebook(extended,new Map([['a',12]])),date);
  const summary=readScaleJustificationSummary(final)!;
  expect(summary.initialKnown).toBe(false);
  expect(summary.snapshot.questions.map(q=>[q.id,q.before,q.after])).toEqual([['a',8,12],['b',6,6],['c',2,2]]);
  expect(parseStoredNotebook(final,'exam')).toEqual(final);
});

it('retains the original snapshot when a personal bonus is added between successive adjustments', () => {
  const initial = seed();
  initial.copies[0].points = { a: 2, b: 3 };
  const first = recordScaleJustification(initial, reweightNotebook(initial, new Map([['a', 5], ['b', 5]])), date);
  const added = enterIndividualBonus(configureIndividualBonus(first, true), 'mia', 2.625);
  const final = recordScaleJustification(added, reweightNotebook(added, new Map([['a', 6], ['b', 4]])), date);
  const loaded = parseStoredNotebook(JSON.parse(JSON.stringify(final)), 'exam');
  const summary = readScaleJustificationSummary(loaded)!;
  expect(summary.initialKnown).toBe(true);
  expect(summary.snapshot.before.individualBonusMax).toBeUndefined();
  expect(summary.snapshot.after.individualBonusEnabled).toBe(true);
  const row = summary.snapshot.copies[0];
  expect(row.individualBonusBefore).toBeUndefined();
  expect(row.individualBonusAfter).toBe(2.625);
  expect(justificationTotal(row.before, summary.snapshot.before, row.individualBonusBefore)?.final).toBe(5);
  expect(justificationTotal(row.after, summary.snapshot.after, row.individualBonusAfter)?.final).toBe(readNotebookResults(loaded).rows[0].total);
});

it('keeps the historic maximum in past PDF evidence when migrating a formerly limited bonus', () => {
  const initial = seed();
  const added = enterIndividualBonus(configureIndividualBonus(initial, true), 'mia', 0.625);
  const adjusted = recordScaleJustification(added, reweightNotebook(added, new Map([['a', 5], ['b', 5]])), date);
  const oldSnapshot = structuredClone(adjusted.scaleJustifications![0]);
  for (const side of [oldSnapshot.before, oldSnapshot.after]) {
    delete side.individualBonusEnabled;
    side.individualBonusMax = 1;
  }
  const old = { ...adjusted, individualBonusEnabled: undefined, individualBonusMax: 1,
    scaleJustifications: [oldSnapshot], scaleJustificationSummary: { snapshot: oldSnapshot, initialKnown: true } };
  const migrated = parseStoredNotebook(JSON.parse(JSON.stringify(old)), 'exam');
  expect(migrated.individualBonusEnabled).toBe(true);
  expect(migrated.scaleJustifications![0]).toEqual(oldSnapshot);
  const changed = enterIndividualBonus(migrated, 'mia', 3.125);
  const next = recordScaleJustification(changed, reweightNotebook(changed, new Map([['a', 6], ['b', 4]])), date);
  const summary = readScaleJustificationSummary(parseStoredNotebook(next, 'exam'))!;
  expect(summary.snapshot.before.individualBonusMax).toBe(1);
  expect(summary.snapshot.after.individualBonusEnabled).toBe(true);
  expect(summary.snapshot.copies[0].individualBonusAfter).toBe(3.125);
});
