import { sumGradeScores } from '../../shared/domain/scorePrecision.ts';
import { validateRubric, type Rubric, type RubricCriterion, type RubricSubcriterion } from './rubric.ts';

export type RubricWorkbookSheet = {
  name: string;
  rows: ReadonlyMap<number, ReadonlyMap<number, string>>;
  merges: readonly { column: number; top: number; bottom: number }[];
};

const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const numberFormat = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });
const readPoints = (value: string) => {
  const match = /^\s*\/?\s*([+-]?\d+(?:[,.]\d{1,2})?)\s*(?:points?|pts?)?\s*$/i.exec(value);
  return match ? Number(match[1].replace(',', '.')) : undefined;
};
const finalTotal = (value: string) => /^(?:note finale|total general|total du bareme|note totale)(?:\s*\/\s*\d+(?:[,.]\d+)?\s*(?:points?|pts?)?)?$/.test(normalize(value));
const summary = (value: string) => /^(?:total par partie|recapitulatif|synthese des points|appreciation generale)$/.test(normalize(value));
const rowNumber = (value: string) => /^(?:q(?:uestion)?\s*)?([1-9]\d{0,2}(?:\.\d{1,3}){0,3}[a-z]?)\s*$/i.exec(value)?.[1].toLowerCase();

function header(sheet: RubricWorkbookSheet) {
  for (const [row, cells] of sheet.rows) {
    if (row > 60) continue;
    const find = (regex: RegExp) => [...cells].find(([, v]) => regex.test(normalize(v)))?.[0];
    const label = find(/^(?:partie\s*\/\s*critere|partie|critere|theme)$/);
    const expected = find(/^(?:elements? attendus?|attendus|attendus de correction)$/);
    const scale = find(/^(?:bareme|points max(?:imum)?|maximum de points)$/);
    const index = find(/^(?:n[°ºo]|numero|question|n[°ºo] de question)$/);
    if (label && expected && scale && index && new Set([label, expected, scale, index]).size === 4) return { row, label, expected, scale, index };
  }
  return undefined;
}

function readDetailedSheet(sheet: RubricWorkbookSheet, columns: NonNullable<ReturnType<typeof header>>, title: string) {
  const rows = [...sheet.rows].filter(([row]) => row > columns.row).sort(([a], [b]) => a - b);
  const numberOf = (cells: ReadonlyMap<number, string>) => rowNumber(cells.get(columns.index) ?? '');
  const sourceNumbers = new Set(rows.flatMap(([, c]) => numberOf(c) ?? []));
  const used = new Set<string>();
  let nextNumber = 1;
  const allocate = (preferred?: string, section?: string) => {
    if (preferred && !used.has(preferred)) { used.add(preferred); return preferred; }
    const qualified = preferred && section && !preferred.includes('.') ? section + '.' + preferred : undefined;
    if (qualified && !used.has(qualified) && !sourceNumbers.has(qualified)) {
      used.add(qualified);
      return qualified;
    }
    while (used.has(String(nextNumber)) || sourceNumbers.has(String(nextNumber))) nextNumber++;
    const value = String(nextNumber++);
    used.add(value);
    return value;
  };

  const criteria: RubricCriterion[] = [];
  const warnings: string[] = [];
  let section: { title: string; expected: string; id: string; questionNumber: string; max: number | undefined; rows: RubricSubcriterion[] } | undefined;
  let declaredTotal: number | undefined;
  let inSummary = false;
  function flush() {
    if (!section) return;
    if (!section.rows.length) {
      warnings.push(`« ${section.title} » n’a aucune ligne notée. Vérifiez le classeur.`);
    } else {
      const max = sumGradeScores(section.rows.map(row => row.maxPoints));
      if (section.max !== undefined && section.max !== max) warnings.push(
        `« ${section.title} » annonce ${numberFormat.format(section.max)} points ; ses lignes totalisent ${numberFormat.format(max)}.`);
      criteria.push({ id: section.id, title: section.title, description: section.expected, questionNumber: section.questionNumber, maxPoints: max, subcriteria: section.rows });
    }
    section = undefined;
  }
  for (const [position, [row, cells]] of rows.entries()) {
    const indexCell = cells.get(columns.index) ?? '';
    const label = cells.get(columns.label) ?? '';
    const expected = cells.get(columns.expected) ?? '';
    const original = numberOf(cells);
    const max = readPoints(cells.get(columns.scale) ?? '');
    const heading = label || (original ? '' : indexCell);
    if ([indexCell, label].some(finalTotal)) { declaredTotal = max; inSummary = true; continue; }
    if ([indexCell, label].some(summary)) { inSummary = true; continue; }
    if (inSummary) continue;
    if (!original && heading) {
      flush();
      const following = rows[position + 1]?.[1];
      const sameLabelContinues = Boolean(label && following && numberOf(following) && following.get(columns.label) === label);
      if (max !== undefined && expected && !sameLabelContinues) {
        criteria.push({ id: `xlsx-${row}`, title: heading, description: expected, maxPoints: max, questionNumber: allocate() });
      } else {
        section = { title: heading, id: `xlsx-${row}`, expected, questionNumber: allocate(), max, rows: [] };
      }
      continue;
    }
    if (!original || (!expected && !label)) continue;
    let group = label;
    if (!group) {
      const merge = sheet.merges.find(m => m.column === columns.label && row > m.top && row <= m.bottom);
      if (merge) group = sheet.rows.get(merge.top)?.get(columns.label) ?? '';
    }
    if (max === undefined) {
      warnings.push(`Ligne ${row} (n° ${original}) sans maximum de points : conservée comme attendu, pas comme note.`);
      if (section && expected) section.expected = [section.expected, group && `${group} :`, expected].filter(Boolean).join('\n');
      else if (expected) throw new Error(`La ligne ${row} contient un attendu sans maximum ni partie à laquelle le rattacher.`);
      continue;
    }
    const questionNumber = allocate(original, section?.questionNumber);
    if (questionNumber !== original) warnings.push(`Le n° ${original} est répété ; la ligne ${row} est distinguée par le n° ${questionNumber} dans le carnet.`);
    const criterion = {
      id: `xlsx-${row}`, questionNumber, maxPoints: max,
      title: (group && group !== section?.title && expected ? `${group} · ${expected}` : expected || group).replace(/\s+/g, ' '),
      description: [questionNumber !== original && `N° d’origine : ${original}`, group && group !== section?.title && group, expected].filter(Boolean).join('\n'),
    };
    if (section) section.rows.push(criterion);
    else criteria.push(criterion);
  }
  flush();
  if (!criteria.length) throw new Error(`Aucune ligne notée dans la feuille « ${sheet.name} ».`);
  const rubric: Rubric = { title, criteria };
  const validation = validateRubric(rubric);
  if (!validation.valid) throw new Error(validation.errors.join(' '));
  if (declaredTotal !== undefined && declaredTotal !== validation.maximumPoints) warnings.push(
    `Le classeur annonce ${numberFormat.format(declaredTotal)} points au total ; les lignes notées donnent ${numberFormat.format(validation.maximumPoints)}. Aucun point n’a été modifié.`);
  return { rubric, warnings };
}

/** Recognise the rubric shape by its headers, not by subject, institution or row offset. */
export function importDetailedRubricWorkbook(sheets: readonly RubricWorkbookSheet[], title: string) {
  const candidates = sheets.flatMap(sheet => {
    const columns = header(sheet);
    return columns ? [{ sheet, columns }] : [];
  });
  const marked = candidates.filter(({ sheet }) => /^(?:grille de correction|bareme(?: detaille)?|modele(?: de bareme)?)$/.test(normalize(sheet.name)));
  if (marked.length === 1) return readDetailedSheet(marked[0].sheet, marked[0].columns, title);
  const pool = marked.length ? marked : candidates;
  const [first, ...others] = pool;
  if (!first) return undefined;
  const result = readDetailedSheet(first.sheet, first.columns, title);
  const comparable = (rubric: Rubric) => JSON.stringify(rubric.criteria, (key, value: unknown) => key === 'id' ? undefined : value);
  if (others.some(({ sheet, columns }) => comparable(readDetailedSheet(sheet, columns, title).rubric) !== comparable(result.rubric))) {
    throw new Error('Plusieurs feuilles contiennent des barèmes différents. Gardez uniquement la feuille du barème à importer.');
  }
  return result;
}
