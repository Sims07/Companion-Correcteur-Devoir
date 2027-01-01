// @vitest-environment jsdom
import { createGradebook } from '../../src/correction/adapters/workbook/createGradebook.ts';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { fillVoiceWorkbook, filterVoiceWorkbookWrites, openVoiceWorkbook, workbookColumn } from '../../src/correction/adapters/workbook/voiceNotebookXlsx.ts';
import { automaticWorkbookPlan, workbookCandidates, mergeWorkbookSuggestions, planWorkbookWrites, workbookHeaders, workbookTargets } from '../../src/correction/domain/voiceNotebookWorkbook.ts';
import type { Notebook } from '../../src/correction/domain/voiceNotebook.ts';

import { detailedRubricXlsx } from '../fixtures/detailedRubricXlsx.ts';
import { importRubricFile } from '../../src/correction/adapters/files/rubricImport.ts';
import { validateRubric } from '../../src/correction/domain/rubric.ts';
import { notebookQuestions } from '../../src/correction/domain/notebookRoster.ts';
import { validQuestionNumbers } from '../../src/correction/domain/voiceNotebook.ts';

const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pkg = 'http://schemas.openxmlformats.org/package/2006/relationships';
const parts = {
  '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
  'xl/workbook.xml': `<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets><sheet name="Notes" sheetId="1" r:id="r1"/><sheet name="Autre" sheetId="2" r:id="r2" state="hidden"/></sheets></workbook>`,
  'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${pkg}"><Relationship Id="r1" Type="${rel}/worksheet" Target="/xl/worksheets/not-rank.xml"/><Relationship Id="r2" Type="${rel}/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="r3" Type="${rel}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
  'xl/sharedStrings.xml': `<sst xmlns="${ns}"><si><t>Nom</t></si><si><t>Prénom</t></si><si><t>Q1</t></si><si><r><t>Note</t></r><r><t> finale</t></r></si></sst>`,
  'xl/worksheets/not-rank.xml': `<worksheet xmlns="${ns}"><sheetData>
    <row r="2"><c r="A2" t="s"><v>0</v></c><c r="B2" t="s"><v>1</v></c><c r="C2" t="s"><v>2</v></c><c r="D2"><v>2</v></c><c r="E2" t="s"><v>3</v></c></row>
    <row r="4"><c r="A4" t="inlineStr"><is><t>Éprouvette</t></is></c><c r="B4" t="inlineStr"><is><t>Alix</t></is></c><c r="C4" s="1"/><c r="E4"><f>SUM(C4:D4)</f><v>0</v></c></row>
    <row r="5"><c r="A5" t="inlineStr"><is><t>Témoin</t></is></c><c r="B5" t="inlineStr"><is><t>Camille</t></is></c><c r="C5"><v>2</v></c></row>
   </sheetData><mergeCells><mergeCell ref="E5:E6"/></mergeCells></worksheet>`,
  'xl/worksheets/sheet2.xml': `<worksheet xmlns="${ns}"><sheetData/></worksheet>`,
};
const fixture = (override: Record<string, string> = {}) => zipSync(Object.fromEntries(
  Object.entries({ ...parts, ...override }).map(([path, text]) => [path, strToU8(text)]),
));
const notebook: Notebook = {
  assignmentId: 'ex', activeCopyId: null, revision: 1,
  questions: [{ id: 'a', label: 'Schéma', maxPoints: 4 }, { id: 'b', label: 'Légende', maxPoints: 6 }],
  copies: [
    { id: 'c', label: 'Alix Eprouvette', points: { a: 0, b: 3.75 } },
    { id: 'd', label: 'Témoin Camille', points: { a: 1 } },
    { id: 'e', label: 'Sans ligne', points: { a: 2 } },
  ],
};

describe('remplissage local du .xlsx existant', () => {
  it('uses shared and inline strings, numeric headers and split names; preserves formulas, styles, other sheets and existing scores', () => {
    const source = fixture();
    const book = openVoiceWorkbook(source);
    expect(book.sheets.map(s => s.name)).toEqual(['Notes']);
    const sheet = book.sheets[0];
    const [header] = workbookHeaders(sheet);
    expect(header.row).toBe(2);
    const targets = workbookTargets(header, notebook);
    expect(targets.map(({ suggested }) => suggested)).toEqual([5, 3, 4]);
    const plan = planWorkbookWrites(sheet, header, notebook, { final: 5, 'q:a': 3, 'q:b': 4 });
    expect(plan.matched.map(({ row }) => row)).toEqual([4, 5]);
    expect(plan.unmatched).toEqual(['Sans ligne']);
    const { safe, skipped } = filterVoiceWorkbookWrites(sheet, plan.writes);
    expect(skipped).toBe(2);
    expect(safe).toEqual([{ column: 3, row: 4, points: 0 }, { column: 4, row: 4, points: 3.75 }]);
    const output = unzipSync(fillVoiceWorkbook(book, 0, safe));
    const xml = strFromU8(output[sheet.path]);
    expect(xml).toContain('<c r="C4" s="1"><v>0</v></c>');
    expect(xml).toContain('<c r="D4"><v>3.75</v></c>');
    expect(xml).toContain('<f>SUM(C4:D4)</f>');
    expect(xml).toContain('<c r="C5"><v>2</v></c>');
    expect(xml).not.toContain('r="D5"');
    for (const [path, original] of Object.entries(parts)) {
      if (path !== sheet.path) expect(strFromU8(output[path])).toBe(original);
    }
    expect(strFromU8(unzipSync(source)[sheet.path])).toBe(parts['xl/worksheets/not-rank.xml']);
    expect(openVoiceWorkbook(fillVoiceWorkbook(book, 0, safe)).sheets[0].rows.get(4)?.get(4)).toBe('3.75');
    expect(filterVoiceWorkbookWrites(sheet, [{ column: 5, row: 5, points: 1 }])).toMatchObject({ safe: [], skipped: 1 });
    expect(() => fillVoiceWorkbook(book, 0, plan.writes)).toThrow();
  });

  it('updates only changed numeric notes, fills gaps, adds a missing pupil, and keeps formulas and the input', () => {
    const path = 'xl/worksheets/not-rank.xml';
    const book = openVoiceWorkbook(fixture({ [path]: `<worksheet xmlns="${ns}"><sheetData>
      <row r="1"><c r="A1" t="inlineStr"><is><t>Élève</t></is></c><c r="B1" t="inlineStr"><is><t>Q1</t></is></c>
      <c r="C1" t="inlineStr"><is><t>Q2</t></is></c><c r="D1" t="inlineStr"><is><t>Note finale</t></is></c></row>
      <row r="2"><c r="A2" t="inlineStr"><is><t>Alix Eprouvette</t></is></c>
      <c r="B2" s="1"><v>2</v></c><c r="D2"><f>SUM(B2:C2)</f><v>2</v></c></row>
      <row r="3"><c r="A3" t="inlineStr"><is><t>Témoin Camille</t></is></c><c r="B3"><v>1.0</v></c>
      <c r="C3"><v>5</v></c></row>
      <row r="5"><c r="A5" t="inlineStr"><is><t>Pied de page</t></is></c></row>
      </sheetData></worksheet>` }));
    const response = { candidate: 0, suggestions: [{ target: 0, column: 4 }, { target: 1, column: 2 }, { target: 2, column: 3 }] };
    const plan = (update = false, raw = response) =>
      automaticWorkbookPlan(book.sheets, workbookCandidates(book.sheets, notebook), notebook, raw, update);
    expect(plan().created).toBe(0);
    expect(filterVoiceWorkbookWrites(book.sheets[0], plan().writes)).toMatchObject({ updated: 0, unchanged: 1, skipped: 2 });
    const refresh = plan(true, { candidate: -1, suggestions: [] });
    expect(refresh).toMatchObject({ created: 1, addedRows: [6], unmatched: [], recoveredFromAbstention: true });
    const outcome = filterVoiceWorkbookWrites(book.sheets[0], refresh.writes);
    expect(outcome).toMatchObject({ updated: 1, unchanged: 1, skipped: 1 });
    const output = fillVoiceWorkbook(book, 0, outcome.safe);
    const xml = strFromU8(unzipSync(output)[path]);
    expect(xml).toContain('<c r="B2" s="1"><v>0</v></c>');
    expect(xml).toContain('<c r="C2"><v>3.75</v></c>');
    expect(xml).toContain('<f>SUM(B2:C2)</f><v>2</v>');
    expect(xml).toContain('<c r="B3"><v>1.0</v></c>');
    expect(xml).toContain('<c r="C3"><v>5</v></c>');
    expect(xml).toContain('<t xml:space="preserve">Sans ligne</t>');
    expect(xml).toContain('<c r="B6"><v>2</v></c>');
    expect(strFromU8(unzipSync(output)['xl/workbook.xml'])).toContain('fullCalcOnLoad="1"');
    expect(book.sheets[0].rows.get(2)?.get(2)).toBe('2');
    const again = openVoiceWorkbook(output);
    const second = automaticWorkbookPlan(again.sheets, workbookCandidates(again.sheets, notebook), notebook, response, true);
    expect(second.created).toBe(0);
    expect(filterVoiceWorkbookWrites(again.sheets[0], second.writes)).toEqual({ safe: [], updated: 0, unchanged: 4, skipped: 1 });
  });

  it('does not append uncertain identities, split names, or pupils outside structured tables', () => {
    const header = new Map<number, string>([[1, 'Élève'], [2, 'Q1']]);
    const old = new Map<number, string>([[1, 'Alix Eprouvette']]);
    const duplicates = { ...notebook, copies: [...notebook.copies, { ...notebook.copies[2], id: 'f' }] };
    const model = { candidate: 0, suggestions: [{ target: 1, column: 2 }] };
    const sheet = { rows: new Map([[1, header], [2, old], [4, old]]), canAppendRows: true };
    const result = automaticWorkbookPlan([sheet], workbookCandidates([sheet], duplicates), duplicates, model, true);
    expect(result.unmatched).toContain('Alix Eprouvette');
    expect(result.unmatched).toContain('Sans ligne');
    expect(result.writes).toEqual([{ row: 5, column: 1, text: 'Témoin Camille' }, { row: 5, column: 2, points: 1 }]);
    for (const blocked of [
      { ...sheet, canAppendRows: false },
      { ...sheet, rows: new Map([[1, new Map([[1, 'Identifiant'], [2, 'Q1']])], [2, old]]) },
    ]) {
      expect(automaticWorkbookPlan([blocked], workbookCandidates([blocked], notebook), notebook, model, true).created).toBe(0);
    }
    const split = openVoiceWorkbook(fixture());
    expect(automaticWorkbookPlan(split.sheets, workbookCandidates(split.sheets, notebook), notebook, {
      candidate: 0, suggestions: [{ target: 0, column: 5 }, { target: 1, column: 3 }, { target: 2, column: 4 }],
    }, true).created).toBe(0);
  });

  it('does not guess homonyms, incompatible scales or column collisions', () => {
    const book = openVoiceWorkbook(fixture());
    const sheet = book.sheets[0];
    const [header] = workbookHeaders(sheet);
    header.columns.set(5, 'Note /20');
    expect(workbookTargets(header, notebook)[0].suggested).toBeNull();
    sheet.rows.set(7, sheet.rows.get(4)!);
    const plan = planWorkbookWrites(sheet, header, notebook, { 'q:a': 3 });
    expect(plan.unmatched).toContain('Alix Eprouvette');
    expect(() => planWorkbookWrites(sheet, header, notebook, { 'q:a': 3, 'q:b': 3 })).toThrow(/différente/);
    expect(workbookColumn(27)).toBe('AA');
  });

  it('keeps confirmed mappings and refuses model proposals for names, impossible columns and wrong scales', () => {
    const [header] = workbookHeaders(openVoiceWorkbook(fixture()).sheets[0]);
    const targets = workbookTargets(header, notebook);
    expect(mergeWorkbookSuggestions(header, targets, { 'q:a': 3 }, [{ target: 2, column: 4 }]))
      .toEqual({ 'q:a': 3, 'q:b': 4 });
    expect(() => mergeWorkbookSuggestions(header, targets, {}, [{ target: 1, column: 1 }])).toThrow();
    expect(() => mergeWorkbookSuggestions(header, targets, {}, [{ target: 2, column: 200 }])).toThrow();
    expect(() => mergeWorkbookSuggestions(header, targets, { 'q:a': 3 }, [{ target: 1, column: 4 }])).toThrow();
    header.columns.set(5, 'Note /20');
    expect(() => mergeWorkbookSuggestions(header, targets, {}, [{ target: 0, column: 5 }])).toThrow();
  });

  it('initializes an empty sheet and keeps unknown destinations and wrong scores out of the model plan', () => {
    const path = 'xl/worksheets/not-rank.xml';
    const book = openVoiceWorkbook(fixture({ [path]: `<worksheet xmlns="${ns}"><dimension ref="A1"/><sheetData/></worksheet>` }));
    const candidates = workbookCandidates(book.sheets, notebook);
    expect(candidates[0]).toMatchObject({ initialize: true, blankRoster: true });
    const suggestions = [{ target: 0, column: 4 }, { target: 1, column: 2 }, { target: 2, column: 3 }];
    const plan = automaticWorkbookPlan(book.sheets, candidates, notebook, { candidate: 0, suggestions });
    expect(plan.created).toBe(3);
    const bytes = fillVoiceWorkbook(book, 0, plan.writes);
    const filled = openVoiceWorkbook(bytes);
    expect([...filled.sheets[0].rows.get(1)!.values()]).toEqual(['Élève', 'Question 1', 'Question 2', 'Note finale sur 10']);
    expect([...filled.sheets[0].rows.get(2)!.values()]).toEqual(['Alix Eprouvette', '0', '3.75', '3.75']);
    expect(filled.sheets[0].rows.get(3)?.has(4)).toBe(false);
    expect(strFromU8(unzipSync(bytes)[path])).toContain('ref="A1:D4"');
    expect(() => automaticWorkbookPlan(book.sheets, candidates, notebook, { candidate: -1, suggestions })).toThrow(/n’a pas trouvé/);
    expect(() => automaticWorkbookPlan(book.sheets, candidates, notebook, {
      candidate: 0, suggestions: [{ target: 1, column: 3, points: 999 }],
    })).toThrow(/contraire/);
  });

  it('recovers a header-only four-question template on abstention, but not ambiguous or populated tables', () => {
    const four = {
      ...notebook,
      questions: Array.from({ length: 4 }, (_, i) => ({ id: 'q' + i, label: 'Sujet ' + i, maxPoints: 5 })),
      copies: notebook.copies.map(copy => ({ ...copy, points: { q0: 0, q1: 1.75, q2: 2, q3: 4 } })),
    };
    const cells = new Map<number, string>([[1, 'Élève'], [2, 'Question 1'], [3, 'Question 2'], [4, 'Question 3'], [5, 'Question 4']]);
    const template = { rows: new Map([[1, cells]]) };
    const response = { candidate: -1, suggestions: [] };
    const plan = (sheets: typeof template[], result = response) =>
      automaticWorkbookPlan(sheets, workbookCandidates(sheets, four), four, result);
    expect(plan([template])).toMatchObject({ created: 3, mapped: 4, recoveredFromAbstention: true });
    expect(plan([template]).writes).toContainEqual({ row: 2, column: 3, points: 1.75 });
    expect(plan([template]).writes).toContainEqual({ row: 2, column: 2, points: 0 });
    expect(() => plan([template, template])).toThrow(/n’a pas trouvé/);
    const duplicate = { rows: new Map([[1, new Map([...cells, [6, 'Q4']])]]) };
    expect(() => plan([duplicate])).toThrow(/n’a pas trouvé/);
    const unknown = { rows: new Map([[1, new Map([...cells, [5, 'Autre résultat']])]]) };
    expect(() => plan([unknown])).toThrow(/n’a pas trouvé/);
    const populated = { rows: new Map([[1, cells], [2, new Map([[1, notebook.copies[0].label]])]]) };
    expect(() => plan([populated])).toThrow(/n’a pas trouvé/);
    expect(() => plan([template], { ...response, candidate: 99 })).toThrow(/n’a pas trouvé/);
  });

  it('rejects protected sheets, invalid files, traversal paths, macros and XML declarations', () => {
    const worksheet = 'xl/worksheets/not-rank.xml';
    expect(() => openVoiceWorkbook(fixture({ [worksheet]: parts[worksheet].replace('</worksheet>', '<sheetProtection/></worksheet>') }))).toThrow(/non protégée/);
    expect(() => openVoiceWorkbook(fixture({ [worksheet]: '<!DOCTYPE worksheet []>' + parts[worksheet] }))).toThrow();
    expect(() => openVoiceWorkbook(fixture({ 'xl/vbaProject.bin': 'non pris en charge' }))).toThrow();
    expect(() => openVoiceWorkbook(fixture({ '../intrus.xml': 'non pris en charge' }))).toThrow();
    expect(() => openVoiceWorkbook(new Uint8Array(20))).toThrow();
  });
});

it('crée localement un classeur lisible avec notes numériques, libellés littéraux et totaux complets uniquement', () => {
  const output = createGradebook({
    assignmentId: 'bio', activeCopyId: null, revision: 1,
    questions: [{ id: 'phase', label: 'Prophase & ADN', maxPoints: 4 }, { id: 'cycle', label: 'Cycle', maxPoints: 3 }],
    copies: [{ id: 'a', label: '=A1<B2', points: { phase: 0, cycle: 2.5 } }, { id: 'b', label: 'Noah', points: { cycle: 1 } }],
  });
  const [sheet] = openVoiceWorkbook(output).sheets;
  expect(sheet.rows.get(1)?.get(2)).toBe('Prophase & ADN / 4');
  expect(sheet.rows.get(2)?.get(1)).toBe('=A1<B2');
  const xml = strFromU8(unzipSync(output)['xl/worksheets/sheet1.xml']);
  expect(xml).toContain('<c r="B2"><v>0</v></c>');
  expect(xml).toContain('<c r="D2"><v>2.5</v></c>');
  expect(xml).not.toContain('<f>');
  expect(xml).not.toMatch(/r="[BD]3"/);
});

describe('import local d’un barème détaillé', () => {
  async function importFixture(options?: Parameters<typeof detailedRubricXlsx>[0]) {
    const bytes = Uint8Array.from(detailedRubricXlsx(options));
    const file = new File([bytes], 'modele.xlsx');
    // jsdom's File lacks arrayBuffer in this runtime.
    Object.defineProperty(file, 'arrayBuffer', { value: async () => bytes.buffer });
    return importRubricFile(file);
  }

  it('chooses the model sheet, reads vertical merges and retains the actual maxima with warnings', async () => {
    const { rubric, warnings } = await importFixture();
    expect(validateRubric(rubric)).toMatchObject({ valid: true, maximumPoints: 3.75 });
    expect(rubric.criteria.map(c => c.title)).toEqual(['Introduction', 'Analyse', 'Rédaction']);
    expect(rubric.criteria[1].subcriteria).toMatchObject([
      { title: 'Méthode · Énoncer les étapes', maxPoints: 1, questionNumber: '1' },
      { title: 'Méthode · Justifier les résultats', maxPoints: 0.75, questionNumber: '2' },
    ]);
    expect(rubric.criteria[1].description).toContain('Indication sans points');
    expect(rubric.criteria[2].subcriteria?.[0].description).toContain('N° d’origine : 1');
    expect(validQuestionNumbers(notebookQuestions(rubric.criteria))).toBe(true);
    expect(warnings.join(' ')).toContain('annonce 1,5 points ; ses lignes totalisent 1,75');
    expect(warnings.join(' ')).toContain('annonce 3,5 points au total ; les lignes notées donnent 3,75');
    expect(JSON.stringify(rubric)).not.toMatch(/non import[ée]e?|autre feuille|TOTAL PAR PARTIE/);
  });

  it('only treats structurally equivalent unnamed sheets as copies of the same rubric', async () => {
    const result = await importFixture({ namedModel: false, different: false });
    expect(result.rubric.criteria).toHaveLength(3);
    await expect(importFixture({ namedModel: false, different: true })).rejects.toThrow('Plusieurs feuilles contiennent des barèmes différents');
  });
});

it('exports the individual bonus separately and includes it in the final grade without extending the maximum', () => {
  const personal = { ...notebook, individualBonusEnabled: true as const, copies: notebook.copies.map((copy, i) =>
    i === 0 ? { ...copy, individualBonusPoints: 2.625 } : copy) };
  const sheet = openVoiceWorkbook(createGradebook(personal)).sheets[0];
  const header = workbookHeaders(sheet)[0];
  expect(header.columns.get(4)).toBe('Bonus professeur');
  expect(header.columns.get(5)).toBe('Total / 10');
  expect(sheet.rows.get(2)?.get(4)).toBe('2.625');
  expect(sheet.rows.get(2)?.get(5)).toBe('6.375');
  expect(sheet.rows.get(3)?.get(4)).toBe('0');
  expect(sheet.rows.get(3)?.has(5)).toBeFalsy();
  const targets = workbookTargets(header, personal);
  expect(targets.find(t => t.label === 'Bonus professeur')).toMatchObject({ suggested: 4, max: null });
  const oldHeader = { ...header, columns: new Map(header.columns).set(4, 'Bonus professeur / 1') };
  expect(workbookTargets(oldHeader, personal).find(t => t.label === 'Bonus professeur')?.suggested).toBeNull();
  expect(() => planWorkbookWrites(sheet, oldHeader, personal, { 'individual-bonus': 4 })).toThrow();
  expect(planWorkbookWrites(sheet, header, personal, { 'individual-bonus': 4, final: 5 }).writes)
    .toContainEqual({ row: 2, column: 5, points: 6.375 });
});
