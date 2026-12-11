import type { Notebook } from './voiceNotebook.ts';
import { readNotebookResults } from './voiceNotebookResults.ts';

export type WorkbookTable = { rows: Map<number, Map<number, string>> };
export type WorkbookHeader = { row: number; columns: Map<number, string>; names: number[] };
export type WorkbookTarget = { key: string; label: string; suggested: number | null; max: number };
export type WorkbookWrite = { row: number; column: number; points: number };
export const finalGradeKey = 'final';

const clean = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim().replace(/\s+/gu, ' ');
export function fitsWorkbookScale(label: string, maximum: number) {
  const match = /(?:\/|\bsur\s+)(\s*\d+(?:[,.]\d+)?)\s*\)?$/i.exec(label);
  return !match || Number(match[1].replace(',', '.')) === maximum;
}
const nameKey = (value: string) => clean(value).replace(/[’']/gu, "'");

export function workbookHeaders({ rows }: WorkbookTable): WorkbookHeader[] {
  return [...rows].filter(([row]) => row <= 40).flatMap(([row, columns]) => {
    const full = [...columns].filter(([, label]) => /^(eleve|etudiant|nom complet|nom et prenom|nom prenom|prenom nom|nom de la copie|copie)$/.test(clean(label)));
    const last = [...columns].filter(([, label]) => /^(nom|nom de famille)$/.test(clean(label)));
    const first = [...columns].filter(([, label]) => clean(label) === 'prenom');
    const names = full.length === 1 ? [full[0][0]] : full.length === 0 && last.length === 1 && first.length <= 1
      ? [last[0][0], ...first.map(([column]) => column)] : [];
    return names.length ? [{ row, columns, names }] : [];
  });
}

function unique<T>(values: T[]): T | null {
  return values.length === 1 ? values[0] : null;
}

export function workbookTargets(header: WorkbookHeader, notebook: Notebook): WorkbookTarget[] {
  const columns = [...header.columns].filter(([column]) => !header.names.includes(column));
  const max = readNotebookResults(notebook).max;
  const total = columns.filter(([, label]) => {
    const m = /^(total(?: des points)?|note(?: finale)?)\s*(?:\(?\/?\s*(\d+(?:[,.]\d+)?)\s*\)?)?$/.exec(clean(label));
    return m && (!m[2] || Number(m[2].replace(',', '.')) === max);
  });
  const targets = [{ key: finalGradeKey, label: `Note finale sur ${max}`, max, suggested: unique(total.map(([column]) => column)) }];
  notebook.questions.forEach((question, index) => {
    const candidates = columns.filter(([, label]) => {
      const expected = index + 1;
      const value = clean(label);
      if (value === clean(question.label)) return true;
      const m = /^(?:(?:q(?:uestion)?)[.\s]*)?(\d+)(?:\s*\/\s*(\d+(?:[,.]\d+)?))?$/.exec(value);
      return m && Number(m[1]) === expected && (!m[2] || Number(m[2].replace(',', '.')) === question.maxPoints);
    }).map(([column]) => column);
    targets.push({ key: 'q:' + question.id, label: `Q${index + 1} · ${question.label}`, max: question.maxPoints, suggested: unique(candidates) });
  });
  return targets.map(target => target.suggested !== null && targets.filter(t => t.suggested === target.suggested).length > 1
    ? { ...target, suggested: null } : target);
}

export function planWorkbookWrites(table: WorkbookTable, header: WorkbookHeader, notebook: Notebook, mapping: Record<string, number>) {
  const validTargets = new Set(workbookTargets(header, notebook).map(target => target.key));
  const selected = Object.entries(mapping);
  if (new Set(selected.map(([, column]) => column)).size !== selected.length ||
    selected.some(([key, column]) => !validTargets.has(key) || !header.columns.has(column) || header.names.includes(column))) {
    throw new Error('Choisissez une colonne différente pour chaque résultat, sans utiliser les colonnes des élèves.');
  }
  const byName = new Map<string, Set<number>>();
  for (const [row, cells] of table.rows) {
    if (row <= header.row) continue;
    const names = header.names.map(column => cells.get(column)?.trim());
    if (!names.every(Boolean)) continue;
    const keys = [nameKey(names.join(' ')), nameKey([...names].reverse().join(' '))];
    for (const key of keys) {
      if (!byName.has(key)) byName.set(key, new Set());
      byName.get(key)?.add(row);
    }
  }
  const rowMatches = notebook.copies.map(copy => unique([...byName.get(nameKey(copy.label)) ?? []]));
  const results = readNotebookResults(notebook);
  const picked = new Map(results.rows.map(row => [row.id, row.total]));
  const writes: WorkbookWrite[] = [];
  const unmatched: string[] = [];
  const matched: { label: string; row: number }[] = [];
  notebook.copies.forEach((copy, i) => {
    const row = rowMatches[i];
    if (row === null || rowMatches.filter(match => match === row).length !== 1) {
      unmatched.push(copy.label);
      return;
    }
    matched.push({ label: copy.label, row });
    for (const [key, column] of selected) {
      const value = key === finalGradeKey ? picked.get(copy.id) : copy.points[key.slice(2)];
      if (typeof value === 'number' && Number.isFinite(value)) writes.push({ row, column, points: value });
    }
  });
  return { writes, matched, unmatched };
}

/** AI suggestions never see or address rows. Local mappings win; conflicts fail closed. */
export function mergeWorkbookSuggestions(
  header: WorkbookHeader, targets: readonly WorkbookTarget[], current: Record<string, number>, response: unknown,
): Record<string, number> {
  if (!Array.isArray(response) || response.length > targets.length) throw new Error('Suggestions de colonnes illisibles.');
  const fields = targets;
  const added = new Map<string, number>();
  for (const entry of response) {
    if (!entry || typeof entry !== 'object' || !Number.isInteger(entry.target) || !Number.isInteger(entry.column)) {
      throw new Error('Suggestions de colonnes illisibles.');
    }
    const target = fields[entry.target];
    const key = target?.key;
    const column = entry.column as number;
    if (!key || Object.hasOwn(current, key) || added.has(key) || !header.columns.has(column) || header.names.includes(column) ||
      !fitsWorkbookScale(header.columns.get(column)!, target.max) || Object.values(current).includes(column) || [...added.values()].includes(column)) {
      throw new Error('Le modèle a proposé des colonnes ambiguës ou indisponibles.');
    }
    added.set(key, column);
  }
  return { ...current, ...Object.fromEntries(added) };
}
