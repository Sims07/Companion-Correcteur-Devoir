export { workbookColumn } from './workbookColumn.ts';
import { workbookColumn } from './workbookColumn.ts';
import { unzipSync, zipSync } from 'fflate';
import type { WorkbookTable, WorkbookWrite } from '../../domain/voiceNotebookWorkbook.ts';

const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const officeRel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pkgRel = 'http://schemas.openxmlformats.org/package/2006/relationships';
const maxBytes = 5 * 1024 * 1024;
const invalid = () => new Error('Ce classeur .xlsx ne peut pas être lu ou contient une structure non prise en charge.');
type Sheet = WorkbookTable & { name: string; path: string; document: XMLDocument; grid: Element; cells: Map<number, Map<number, Element>> };

function loadXml(files: Record<string, Uint8Array>, path: string, ns: string, root: string): XMLDocument {
  const bytes = files[path];
  if (!bytes || bytes.length > maxBytes) throw invalid();
  const xml = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw invalid();
  const dom = new DOMParser().parseFromString(xml, 'application/xml');
  if (dom.documentElement.localName !== root || dom.documentElement.namespaceURI !== ns || dom.querySelector('parsererror')) throw invalid();
  return dom;
}

function children(parent: Element, element: string) {
  return Array.from(parent.children).filter(node => node.namespaceURI === main && node.localName === element);
}

function address(ref: string | null) {
  const m = /^([A-Z]{1,3})([1-9]\d{0,6})$/.exec(ref ?? '');
  if (!m) throw invalid();
  const column = [...m[1]].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
  const row = Number(m[2]);
  if (column > 16_384 || row > 1_048_576) throw invalid();
  return { column, row };
}

function textRuns(node: Element): string {
  return [...children(node, 't'), ...children(node, 'r').flatMap(run => children(run, 't'))].map(t => t.textContent ?? '').join('');
}

function sheetPath(target: string | null): string {
  const safe = target?.startsWith('/') ? target.slice(1) : 'xl/' + target;
  if (!safe || !/^xl\/(?:[A-Za-z0-9._ -]+\/)*[A-Za-z0-9._ -]+\.xml$/.test(safe) ||
    safe.split('/').some(part => part === '..' || part === '.')) throw invalid();
  return safe;
}

export function openVoiceWorkbook(input: Uint8Array) {
  if (input.length > maxBytes) throw new Error('Choisissez un classeur .xlsx de 5 Mo maximum.');
  let budget = 32 * 1024 * 1024;
  const entries = new Set<string>();
  const files = unzipSync(input, { filter(entry) {
    budget -= entry.originalSize;
    if (budget < 0 || entries.size >= 300 || entries.has(entry.name) ||
      entry.name.split('/').some(part => part === '..' || part === '.') || entry.name.includes('\\')) throw invalid();
    entries.add(entry.name);
    return true;
  } });
  const contentTypes = loadXml(files, '[Content_Types].xml', 'http://schemas.openxmlformats.org/package/2006/content-types', 'Types');
  if (Array.from(contentTypes.documentElement.children).some(element => /macroEnabled|vbaProject|digital-signature/i.test(element.getAttribute('ContentType') ?? '')) ||
    Object.keys(files).some(path => /vbaProject|^_xmlsignatures\//i.test(path))) throw invalid();
  const workbook = loadXml(files, 'xl/workbook.xml', main, 'workbook');
  const rels = loadXml(files, 'xl/_rels/workbook.xml.rels', pkgRel, 'Relationships');
  const relationships = Array.from(rels.getElementsByTagNameNS(pkgRel, 'Relationship'));
  const sharedRel = relationships.find(rel => rel.getAttribute('Type') === officeRel + '/sharedStrings');
  const strings = sharedRel && sharedRel.getAttribute('TargetMode') !== 'External'
    ? children(loadXml(files, sheetPath(sharedRel.getAttribute('Target')), main, 'sst').documentElement, 'si').map(textRuns) : [];
  const visible = Array.from(workbook.getElementsByTagNameNS(main, 'sheet')).filter(s => !s.hasAttribute('state') || s.getAttribute('state') === 'visible');
  if (visible.length > 30) throw invalid();
  const sheets: Sheet[] = [];
  for (const s of visible) {
    const rel = relationships.find(r => r.getAttribute('Id') === s.getAttributeNS(officeRel, 'id'));
    if (!rel || rel.getAttribute('TargetMode') === 'External' || rel.getAttribute('Type') !== officeRel + '/worksheet') continue;
    const path = sheetPath(rel.getAttribute('Target'));
    const document = loadXml(files, path, main, 'worksheet');
    const root = document.documentElement;
    if (children(root, 'sheetProtection').length) continue;
    const grid = children(root, 'sheetData')[0];
    if (!grid) continue;
    const rows = new Map<number, Map<number, string>>();
    const cells = new Map<number, Map<number, Element>>();
    let lastContentRow = 0;
    for (const node of children(grid, 'row')) {
      const row = Number(node.getAttribute('r'));
      if (!Number.isInteger(row) || row < 1 || row > 1_048_576 || cells.has(row)) throw invalid();
      const indexed = new Map<number, Element>();
      const values = new Map<number, string>();
      for (const cell of children(node, 'c')) {
        const pos = address(cell.getAttribute('r'));
        if (pos.row !== row || indexed.has(pos.column)) throw invalid();
        indexed.set(pos.column, cell);
        if (cell.children.length || cell.hasAttribute('cm') || cell.hasAttribute('vm')) lastContentRow = Math.max(lastContentRow, row);
        if (children(cell, 'f').length) continue;
        const type = cell.getAttribute('t');
        const v = children(cell, 'v')[0]?.textContent;
        const inline = children(cell, 'is')[0];
        const value = type === 's' && v != null ? strings[Number(v)] : type === 'inlineStr' && inline ? textRuns(inline)
          : !type || ['n', 'str'].includes(type) ? v : null;
        if (value?.trim()) values.set(pos.column, value.trim());
      }
      cells.set(row, indexed);
      if (values.size) rows.set(row, values);
    }
    sheets.push({ canAppendRows: !children(root, 'tableParts').length && !children(root, 'autoFilter').length, name: s.getAttribute('name') ?? 'Feuille', path, document, grid, cells, rows, lastContentRow });
  }
  if (!sheets.length) throw new Error('Aucune feuille visible et non protégée dans ce classeur.');
  return { sheets, files };
}

export function readWorkbookVerticalMerges(sheet: Sheet) {
  return Array.from(sheet.document.getElementsByTagNameNS(main, 'mergeCell')).flatMap(element => {
    const ref = element.getAttribute('ref');
    const [start, end] = ref?.split(':') ?? [];
    if (!start || !end) return [];
    const a = address(start), b = address(end);
    return a.column === b.column && a.row < b.row ? [{ column: a.column, top: a.row, bottom: b.row }] : [];
  });
}

function ranges(sheet: Sheet) {
  const dom = sheet.document;
  const areas = [...Array.from(dom.getElementsByTagNameNS(main, 'mergeCell')), ...Array.from(dom.getElementsByTagNameNS(main, 'f'))]
    .flatMap(element => {
      const ref = element.getAttribute('ref');
      if (!ref) return [];
      const [a, b = a] = ref.split(':');
      return [[address(a.replace(/\$/g, '')), address(b.replace(/\$/g, ''))]];
    });
  return (row: number, column: number) => areas.some(([a, b]) =>
    row >= a.row && row <= b.row && column >= a.column && column <= b.column);
}

export function filterVoiceWorkbookWrites(sheet: Sheet, writes: readonly WorkbookWrite[]) {
  const blocked = ranges(sheet);
  const safe: WorkbookWrite[] = [];
  let unchanged = 0;
  let updated = 0;
  for (const write of writes) {
    const cell = sheet.cells.get(write.row)?.get(write.column);
    if (!Number.isInteger(write.row) || write.row < 1 || write.row > 1_048_576 ||
      !Number.isInteger(write.column) || write.column < 1 || write.column > 16_384 || blocked(write.row, write.column) ||
      (cell && (cell.hasAttribute('cm') || cell.hasAttribute('vm') || ![null, 'n'].includes(cell.getAttribute('t'))))) continue;
    if (cell?.children.length) {
      const [old] = children(cell, 'v');
      // Only a plain numeric value can be replaced, never a formula or text.
      const previous = old?.textContent?.trim();
      if (!('points' in write) || cell.children.length !== 1 || !old || old.children.length) continue;
      if (previous) {
        if (!Number.isFinite(Number(previous))) continue;
        if (Number(previous) === write.points) { unchanged++; continue; }
        if (!write.replace) continue;
        updated++;
      }
    }
    safe.push(write);
  }
  return { safe, skipped: writes.length - safe.length - unchanged, unchanged, updated };
}

export function fillVoiceWorkbook(book: ReturnType<typeof openVoiceWorkbook>, sheetIndex: number, writes: readonly WorkbookWrite[]) {
  const sheet = book.sheets[sheetIndex];
  if (!sheet || !writes.length || new Set(writes.map(({ row, column }) => `${row}:${column}`)).size !== writes.length) throw invalid();
  const checked = filterVoiceWorkbookWrites(sheet, writes);
  if (checked.safe.length !== writes.length) throw invalid();
  const document = sheet.document.cloneNode(true) as XMLDocument;
  const grid = children(document.documentElement, 'sheetData')[0];
  const rows = new Map(children(grid, 'row').map(row => [Number(row.getAttribute('r')), row]));
  for (const write of writes) {
    let row = rows.get(write.row);
    if (!row) {
      row = document.createElementNS(main, 'row');
      row.setAttribute('r', String(write.row));
      const next = children(grid, 'row').find(item => Number(item.getAttribute('r')) > write.row);
      grid.insertBefore(row, next ?? null);
      rows.set(write.row, row);
    }
    const ref = workbookColumn(write.column) + write.row;
    let cell = children(row, 'c').find(item => item.getAttribute('r') === ref);
    if (!cell) {
      cell = document.createElementNS(main, 'c');
      cell.setAttribute('r', ref);
      const next = Array.from(row.children).find(item => item.localName !== 'c' || address(item.getAttribute('r')).column > write.column);
      row.insertBefore(cell, next ?? null);
    }
    if ('text' in write) {
      cell.setAttribute('t', 'inlineStr');
      const inline = document.createElementNS(main, 'is');
      const text = document.createElementNS(main, 't');
      text.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
      text.textContent = write.text;
      inline.appendChild(text);
      cell.appendChild(inline);
    } else {
      if (!Number.isFinite(write.points)) throw invalid();
      const value = children(cell, 'v')[0] ?? document.createElementNS(main, 'v');
      value.textContent = String(write.points);
      if (!value.parentNode) cell.appendChild(value);
    }
  }
  const dimension = children(document.documentElement, 'dimension')[0];
  if (dimension) {
    const bounds = (dimension.getAttribute('ref') ?? '').split(':').map(address).reduce((area, pos) => ({
      firstColumn: Math.min(area.firstColumn, pos.column), lastColumn: Math.max(area.lastColumn, pos.column),
      firstRow: Math.min(area.firstRow, pos.row), lastRow: Math.max(area.lastRow, pos.row),
    }), { firstColumn: Infinity, firstRow: Infinity, lastColumn: 0, lastRow: 0 });
    for (const write of writes) {
      bounds.firstColumn = Math.min(bounds.firstColumn, write.column);
      bounds.lastColumn = Math.max(bounds.lastColumn, write.column);
      bounds.firstRow = Math.min(bounds.firstRow, write.row);
      bounds.lastRow = Math.max(bounds.lastRow, write.row);
    }
    const start = workbookColumn(bounds.firstColumn) + bounds.firstRow;
    const end = workbookColumn(bounds.lastColumn) + bounds.lastRow;
    dimension.setAttribute('ref', start === end ? start : start + ':' + end);
  }
  const xml = new XMLSerializer().serializeToString(document);
  const files = { ...book.files, [sheet.path]: new TextEncoder().encode(xml) };
  if (checked.updated) {
    // Formula XML is untouched; Excel recalculates its cached results on open.
    const workbook = loadXml(files, 'xl/workbook.xml', main, 'workbook');
    const root = workbook.documentElement;
    let calc = children(root, 'calcPr')[0];
    if (!calc) {
      calc = workbook.createElementNS(main, 'calcPr');
      const next = Array.from(root.children).find(element =>
        /^(oleSize|customWorkbookViews|pivotCaches|smartTagPr|smartTagTypes|webPublishing|fileRecoveryPr|webPublishObjects|extLst)$/.test(element.localName));
      root.insertBefore(calc, next ?? null);
    }
    calc.setAttribute('fullCalcOnLoad', '1');
    files['xl/workbook.xml'] = new TextEncoder().encode(new XMLSerializer().serializeToString(workbook));
  }
  return zipSync(files, { level: 3 });
}
