import { individualBonusLabel, individualBonusPoints } from './individualBonus.ts';
import type { Notebook } from './voiceNotebook.ts';
import { readNotebookResults } from './voiceNotebookResults.ts';

export type WorkbookTable = { rows: Map<number, Map<number, string>>; lastContentRow?: number; canAppendRows?: boolean };
export type WorkbookHeader = { row: number; columns: Map<number, string>; names: number[] };
export type WorkbookTarget = { key: string; label: string; suggested: number | null; max: number };
export type WorkbookWrite = { row: number; column: number; points: number; replace?: boolean } | { row: number; column: number; text: string };
export const finalGradeKey = 'final';
const individualBonusKey = 'individual-bonus';

const clean = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim().replace(/\s+/gu, ' ');
export function fitsWorkbookScale(label: string, maximum: number) {
  const match = /(?:\/|\bsur\s+)(\s*\d+(?:[,.]\d+)?)\s*\)?$/i.exec(label);
  return !match || Number(match[1].replace(',', '.')) === maximum;
}
const nameKey = (value: string) => clean(value).replace(/[’']/gu, "'");

export function workbookHeaders({ rows }: WorkbookTable): WorkbookHeader[] {
  return [...rows].filter(([row]) => row <= 40).flatMap(([row, columns]) => {
    const full = [...columns].filter(([, label]) => /^(eleve|etudiant|identifiant|identifiant eleve|id eleve|matricule|nom complet|nom et prenom|nom prenom|prenom nom|nom de la copie|copie)$/.test(clean(label)));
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
      const expected = question.numero ?? String(index + 1);
      const value = clean(label);
      if (value === clean(question.label)) return true;
      const m = /^(?:(?:q(?:uestion)?)[.\s]*)?(\d+(?:\.\d+)*)(?:\s*\/\s*(\d+(?:[,.]\d+)?))?$/.exec(value);
      return m && m[1] === expected && (!m[2] || Number(m[2].replace(',', '.')) === question.maxPoints);
    }).map(([column]) => column);
    targets.push({ key: 'q:' + question.id, label: `Q${question.numero ?? index + 1} · ${question.label}`, max: question.maxPoints, suggested: unique(candidates) });
  });
  if (notebook.individualBonusMax !== undefined) {
    const maximum = notebook.individualBonusMax;
    const matches = columns.filter(([, label]) => /^bonus professeur(?:\s*\/\s*\d+(?:[,.]\d+)?)?$/.test(clean(label)) && fitsWorkbookScale(label, maximum));
    targets.push({ key: individualBonusKey, label: individualBonusLabel, max: maximum, suggested: unique(matches.map(([column]) => column)) });
  }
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
  const workbookMatches = notebook.copies.map(copy => [...byName.get(nameKey(copy.label)) ?? []]);
  const rowMatches = workbookMatches.map(unique);
  const matchCounts = new Map<number, number>();
  for (const row of rowMatches) if (row !== null) matchCounts.set(row, (matchCounts.get(row) ?? 0) + 1);
  const results = readNotebookResults(notebook);
  const picked = new Map(results.rows.map(row => [row.id, row.total]));
  const writes: WorkbookWrite[] = [];
  const unmatched: string[] = [];
  const matched: { label: string; row: number }[] = [];
  notebook.copies.forEach((copy, i) => {
    const row = rowMatches[i];
    if (row === null || matchCounts.get(row) !== 1) {
      unmatched.push(copy.label);
      return;
    }
    matched.push({ label: copy.label, row });
    for (const [key, column] of selected) {
      const value = key === finalGradeKey ? picked.get(copy.id) : key === individualBonusKey ? individualBonusPoints(copy) : copy.points[key.slice(2)];
      if (typeof value === 'number' && Number.isFinite(value)) writes.push({ row, column, points: value });
    }
  });
  const labels = new Map<string, number>();
  for (const copy of notebook.copies) {
    const key = nameKey(copy.label);
    labels.set(key, (labels.get(key) ?? 0) + 1);
  }
  const absent = notebook.copies.filter((copy, i) => workbookMatches[i].length === 0 && labels.get(nameKey(copy.label)) === 1);
  return { writes, matched, unmatched, absent };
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

export type WorkbookCandidate = { sheet: number; header: WorkbookHeader; initialize: boolean; blankRoster: boolean };

export function workbookCandidates(sheets: readonly WorkbookTable[], notebook: Notebook): WorkbookCandidate[] {
  return sheets.flatMap<WorkbookCandidate>((sheet, index) => {
    const last = sheet.lastContentRow ?? [...sheet.rows.keys()].reduce((max, row) => Math.max(max, row), 0);
    const headers = workbookHeaders(sheet);
    if (last === 0 && !headers.length) {
      const columns = new Map<number, string>([[1, 'Élève']]);
      notebook.questions.forEach((question, i) => columns.set(i + 2, `Question ${question.numero ?? i + 1}`));
      if (notebook.individualBonusMax !== undefined) columns.set(notebook.questions.length + 2, individualBonusLabel + " / " + notebook.individualBonusMax);
      columns.set(notebook.questions.length + 2 + Number(notebook.individualBonusMax !== undefined), `Note finale sur ${readNotebookResults(notebook).max}`);
      return [{ sheet: index, header: { row: 1, names: [1], columns }, initialize: true, blankRoster: true }];
    }
    return headers.map(header => ({
      sheet: index, header, initialize: false, blankRoster: headers.length === 1 && last === header.row && header.names.length === 1,
    }));
  });
}

/** The model chooses the destination and correspondence, never the grades or arbitrary cells. */
export function automaticWorkbookPlan(
  sheets: readonly WorkbookTable[], candidates: readonly WorkbookCandidate[], notebook: Notebook, raw: unknown, updateExisting = false,
) {
  if (!raw || typeof raw !== 'object' || !('candidate' in raw) || !('suggestions' in raw) ||
    !Number.isInteger(raw.candidate)) throw new Error('LM Studio n’a pas proposé de destination exploitable.');
  // Recover only from a clean abstention on a single explicitly labelled table.
  // A populated table must also have a matching pupil, and only in update mode.
  const abstained = raw.candidate === -1 && Array.isArray(raw.suggestions) && raw.suggestions.length === 0;
  const only = candidates.length === 1 ? candidates[0] : undefined;
  const anchored = only && updateExisting &&
    planWorkbookWrites(sheets[only.sheet], only.header, notebook, {}).matched.length > 0;
  const selection = abstained && only && !only.initialize && (only.blankRoster || anchored)
    ? only : candidates[raw.candidate as number];
  if (!selection) throw new Error('LM Studio n’a pas trouvé de tableau de notes dans ce classeur.');
  const { sheet, header, initialize, blankRoster } = selection;
  const targets = workbookTargets(header, notebook);
  const available = new Map([...header.columns].filter(([column]) => !header.names.includes(column)).slice(0, 100));
  if (abstained && targets.some(({ key, suggested, max }) => key !== finalGradeKey && key !== individualBonusKey &&
    (suggested === null || !available.has(suggested) || !fitsWorkbookScale(available.get(suggested)!, max)))) {
    throw new Error('LM Studio n’a pas trouvé de tableau de notes dans ce classeur.');
  }
  const exact = abstained ? Object.fromEntries(targets.flatMap(({ key, suggested, max }) =>
    suggested !== null && available.has(suggested) && fitsWorkbookScale(available.get(suggested)!, max)
      ? [[key, suggested]] : [])) : {};
  const mapping = mergeWorkbookSuggestions({ ...header, columns: available }, targets, exact, raw.suggestions);
  if (!Object.keys(mapping).length) throw new Error('LM Studio n’a pas reconnu de colonne correspondant au barème.');
  if (targets.some(({ key, suggested }) => suggested !== null && mapping[key] !== suggested)) {
    throw new Error('LM Studio a proposé une correspondance contraire aux en-têtes explicites.');
  }
  const mapped = Object.keys(mapping).filter(key => key.startsWith('q:')).length;
  const table = sheets[sheet];
  const result = blankRoster ? null : planWorkbookWrites(table, header, notebook, mapping);
  const existing: WorkbookWrite[] = result?.writes.map(write =>
    updateExisting && 'points' in write ? { ...write, replace: true } : write) ?? [];
  const identityLabel = clean(header.columns.get(header.names[0]) ?? '');
  // Never guess a split name or invent an identifier, and do not append
  // outside a structured/filtered Excel table or underneath another table.
  const append = updateExisting && header.names.length === 1 &&
    !/^(identifiant|id eleve|matricule)/.test(identityLabel) && table.canAppendRows !== false &&
    workbookHeaders(table).length === 1;
  const copies = (blankRoster ? notebook.copies : append ? result?.absent ?? [] : [])
    .filter(copy => Object.values(copy.points).some(Number.isFinite));
  const syntheticRows = new Map<number, Map<number, string>>();
  const last = blankRoster ? header.row : [...table.rows.keys()].reduce((max, row) => Math.max(max, row), table.lastContentRow ?? header.row);
  copies.forEach((copy, i) => syntheticRows.set(last + i + 1, new Map([[header.names[0], copy.label]])));
  // Reuse the matching policy here so ambiguous copies cannot create new rows.
  const inserted = planWorkbookWrites({ rows: syntheticRows }, header, { ...notebook, copies }, mapping);
  const writtenRows = new Set(inserted.writes.map(write => write.row));
  const roster: WorkbookWrite[] = inserted.matched.filter(({ row }) => writtenRows.has(row))
    .map(({ row, label }) => ({ row, column: header.names[0], text: label }));
  const headers: WorkbookWrite[] = initialize && roster.length ? [...header.columns]
    .map(([column, text]) => ({ row: header.row, column, text })) : [];
  const recorded = new Set(inserted.matched.filter(({ row }) => writtenRows.has(row)).map(({ label }) => label));
  return {
    writes: [...headers, ...existing, ...roster, ...inserted.writes],
    sheet, recoveredFromAbstention: abstained, created: roster.length, addedRows: [...writtenRows], mapped,
    unmatched: (result?.unmatched ?? inserted.unmatched).filter(label => !recorded.has(label)),
  };
}
