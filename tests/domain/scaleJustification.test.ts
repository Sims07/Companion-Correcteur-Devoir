import { expect, it } from 'vitest';
import { applyNotebookCommands, createNotebook, parseStoredNotebook, removeNotebookCopy, reweightNotebook } from '../../src/correction/domain/voiceNotebook.ts';
import { addBonus, setBonusCap, undoBonus } from '../../src/correction/domain/notebookBonus.ts';
import { justificationTotal, recordScaleJustification, scaleJustificationLimit } from '../../src/correction/domain/scaleJustification.ts';
import { createVoiceNotebookStorage } from '../../src/correction/adapters/storage/voiceNotebook.ts';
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
