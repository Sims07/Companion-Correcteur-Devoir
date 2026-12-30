import { expect, it } from 'vitest';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createScaleJustificationPdf } from '../../src/correction/adapters/files/scaleJustificationPdf.ts';
import { createNotebook, reweightNotebook } from '../../src/correction/domain/voiceNotebook.ts';
import { addBonus } from '../../src/correction/domain/notebookBonus.ts';
import { readScaleJustificationSummary, recordScaleJustification } from '../../src/correction/domain/scaleJustification.ts';

const before = createNotebook('exam', [{id:'a',label:'Mitose',maxPoints:4},{id:'b',label:'Analyse',maxPoints:6}]);
before.copies = [{id:'mia',label:'Mia',points:{a:4,b:6}}, {id:'noah',label:'Noah',points:{a:0}}];
const snapshot = recordScaleJustification(before,addBonus(before,'a',new Map([['b',4]])),'2026-12-29T10:00:00Z').scaleJustifications![0];
async function pages(blob: Blob) {
  const doc = getDocument({data:new Uint8Array(await blob.arrayBuffer()),useSystemFonts:true});
  try {
    const loaded=await doc.promise;
    return await Promise.all(Array.from({length:loaded.numPages},async (_,i)=>
      (await (await loaded.getPage(i+1)).getTextContent()).items.flatMap(item=>'str' in item?[item.str]:[]).join(' ')));
  } finally { await doc.destroy(); }
}
it('prints the common rubric without any identifying information',async()=>{
  const text=(await pages(createScaleJustificationPdf({title:'Biologie',snapshot,copies:before.copies,mode:'rubric'}))).join(' ');
  expect(text).toContain('Modification du barème');
  expect(text).toContain('4 bonus');
  expect(text).toContain('Barème hors bonus');
  expect(text).not.toMatch(/Mia|Noah/);
});
it('prints one self-contained student sheet per copy including cap and incomplete note',async()=>{
  const input={title:'Biologie',snapshot,copies:before.copies,mode:'copies' as const};
  const text=await pages(createScaleJustificationPdf(input));
  expect(text).toHaveLength(2);
  expect(text[0]).toContain('Mia');
  expect(text[0]).toContain('10 / 10');
  expect(text[0]).toContain('Total avant plafonnement');
  expect(text[0]).toContain('14');
  expect(text[0]).not.toContain('Noah');
  expect(text[1]).toContain('Noah');
  expect(text[1]).toContain('0 / 4');
  expect(text[1]).toContain('Incomplète');
  expect(text[1]).not.toContain('Mia');
  const individual=await pages(createScaleJustificationPdf({...input,copies:[before.copies[1]]}));
  expect(individual).toHaveLength(1);
  expect(individual[0]).not.toContain('Mia');
});
it('repeats the identity and header on continuation pages without dropping the total',async()=>{
  const long={...snapshot,questions:Array.from({length:100},(_,i)=>({...snapshot.questions[0],label:'Question '+(i+1)+' : '+'Détail scientifique '.repeat(16)})),
    copies:[{id:'mia',before:Array(100).fill(0),after:Array(100).fill(0)}]};
  const text=await pages(createScaleJustificationPdf({title:'Biologie',snapshot:long,copies:[before.copies[0]],mode:'copies'}));
  expect(text.length).toBeGreaterThan(2);
  expect(text.every(page=>page.includes('Mia')&&page.includes('Avant')&&page.includes('Après'))).toBe(true);
  expect(text.join(' ')).toContain('Question 100');
  expect(text.at(-1)).toContain('Note à la validation');
});

it('prints the first and final validated marks, not the intermediate adjustment',async()=>{
  const first=recordScaleJustification(before,reweightNotebook(before,new Map([['a',8]])),'2026-12-29T10:00:00Z');
  const final=recordScaleJustification(first,reweightNotebook(first,new Map([['a',12]])),'2026-12-29T11:00:00Z');
  const cumulative=readScaleJustificationSummary(final)!.snapshot;
  const input={title:'Biologie',snapshot:cumulative,copies:[before.copies[0]],comparison:'initial-final' as const};
  const common=(await pages(createScaleJustificationPdf({...input,mode:'rubric'}))).join(' ');
  expect(common).toContain('Initial');
  expect(common).toContain('Final');
  expect(common).toContain('Barème initial : 10 pts');
  expect(common).toContain('final : 18 pts');
  expect(common).not.toContain('Mia');
  const [student]=await pages(createScaleJustificationPdf({...input,mode:'copies'}));
  expect(student).toContain('4 / 4');
  expect(student).toContain('12 / 12');
  expect(student).not.toContain('8 / 8');
  expect(student).toContain('10 / 10');
  expect(student).toContain('18 / 18');
  const degraded=(await pages(createScaleJustificationPdf({...input,comparison:'earliest-final',mode:'rubric'}))).join(' ');
  expect(degraded).toContain('Historique initial indisponible');
  expect(degraded).toContain('Premier état');
});
