import { sumGradeScores } from '../../shared/domain/scorePrecision.ts';

export interface DirectRubricRow {
  number: string | null;
  section: string;
  group: string;
  label: string;
  points: number | null;
  bonus: boolean;
}

export interface DirectRubricPage {
  page: number;
  rows: DirectRubricRow[];
  printedTotal: number | null;
  warnings: string[];
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function decimal(value: unknown): number | null {
  if (value === null) return null;
  if (typeof value !== 'string' || !/^-?\d{1,7}([.,]\d{1,8})?$/.test(value)) throw new Error('Valeur de points illisible.');
  return Number(value.replace(',', '.'));
}

export function parseDirectRubricPage(raw: string, page: number): DirectRubricPage {
  const value: unknown = JSON.parse(raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, ''));
  if (!record(value) || !Array.isArray(value.rows) || !Array.isArray(value.warnings)) throw new Error('JSON de la grille incomplet.');
  return {
    page,
    printedTotal: decimal(value.printedTotal),
    warnings: value.warnings.map(warning => {
      if (typeof warning !== 'string') throw new Error('Avertissement illisible.');
      return warning.trim();
    }).filter(Boolean),
    rows: value.rows.map(row => {
      if (!record(row) || !(row.number === null || typeof row.number === 'string') ||
        typeof row.section !== 'string' || typeof row.group !== 'string' ||
        typeof row.label !== 'string' || !row.label.trim() || typeof row.bonus !== 'boolean') {
        throw new Error('Une ligne du barème est illisible.');
      }
      return { number: row.number?.trim() || null, section: row.section.trim(), group: row.group.trim(),
        label: row.label.trim(), points: decimal(row.points), bonus: row.bonus };
    }),
  };
}

export function summarizeDirectRubric(pages: readonly DirectRubricPage[]) {
  const rows = pages.flatMap(({ page, rows }) => rows.map(row => ({ ...row, page })));
  const totals = [...new Set(pages.flatMap(page => page.printedTotal === null ? [] : [page.printedTotal]))];
  const printedTotal = totals.length === 1 ? totals[0] : null;
  return {
    rows,
    regularTotal: sumGradeScores(rows.filter(row => !row.bonus).flatMap(row => row.points === null ? [] : [row.points])),
    bonusTotal: sumGradeScores(rows.filter(row => row.bonus).flatMap(row => row.points === null ? [] : [row.points])),
    printedTotal,
    conflictingTotals: totals.length > 1,
    unresolvedRows: rows.filter(row => row.points === null && !row.bonus).length,
  };
}
