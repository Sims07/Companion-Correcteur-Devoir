import { individualBonusLabel, individualBonusPoints } from '../../domain/individualBonus.ts';
import { strToU8, zipSync } from 'fflate';
import { isBonus } from '../../domain/notebookBonus.ts';
import type { Notebook } from '../../domain/voiceNotebook.ts';
import { readNotebookResults } from '../../domain/voiceNotebookResults.ts';
import { workbookColumn } from './workbookColumn.ts';

const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rels = 'http://schemas.openxmlformats.org/package/2006/relationships';
const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml';

function row(index: number, values: (number | string | null)[]) {
  const cells = values.map((value, col) => {
    if (value === null) return '';
    const address = workbookColumn(col + 1) + index;
    if (typeof value === 'number') return `<c r="${address}"><v>${value}</v></c>`;
    // Labels remain literal strings, including names starting with an Excel formula prefix.
    const text = value.replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return `<c r="${address}" t="inlineStr"><is><t xml:space="preserve">${text}</t></is></c>`;
  });
  return `<row r="${index}">${cells.join('')}</row>`;
}

export function createGradebook(notebook: Notebook): Uint8Array {
  const { rows, max } = readNotebookResults(notebook);
  const headers = ['Étudiant', ...notebook.questions.map(q => (isBonus(notebook, q.id) ? 'Bonus · ' : '') + q.label + ' / ' + q.maxPoints), ...(notebook.individualBonusMax === undefined ? [] : [individualBonusLabel + ' / ' + notebook.individualBonusMax]), 'Total / ' + max];
  const data = notebook.copies.map((copy, i) => row(i + 2, [copy.label, ...notebook.questions.map(q =>
    Object.hasOwn(copy.points, q.id) ? copy.points[q.id] : null), ...(notebook.individualBonusMax === undefined ? [] : [individualBonusPoints(copy)]), rows[i].total]));
  return zipSync({
    '[Content_Types].xml': strToU8(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Override PartName="/xl/workbook.xml" ContentType="${mime}.sheet.main+xml"/>
      <Override PartName="/xl/worksheets/sheet1.xml" ContentType="${mime}.worksheet+xml"/></Types>`),
    '_rels/.rels': strToU8(`<Relationships xmlns="${rels}"><Relationship Id="r1" Type="${office}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml': strToU8(`<workbook xmlns="${ns}" xmlns:r="${office}"><sheets><sheet name="Notes" sheetId="1" r:id="r1"/></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<Relationships xmlns="${rels}"><Relationship Id="r1" Type="${office}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`),
    'xl/worksheets/sheet1.xml': strToU8(`<worksheet xmlns="${ns}"><sheetViews><sheetView workbookViewId="0">
      <pane xSplit="1" ySplit="1" topLeftCell="B2" activePane="bottomRight" state="frozen"/></sheetView></sheetViews>
      <cols><col min="1" max="${headers.length}" width="28" customWidth="1"/></cols>
      <sheetData>${row(1, headers)}${data.join('')}</sheetData></worksheet>`),
  });
}
