import type { RecoveredRubricCriterion } from './rubricResponseRecovery.ts';

const rowMarker = /^GROUPE_BARÈME\s*\|\s*([^|]+?)\s*\|\s*(\d{1,5}[a-z]?(?:\.\d{1,5}[a-z]?)*)\s*\|\s*(\d{1,7}(?:[.,]\d{1,8})?)\s*$/iu;
const normalizeLabel = (label: string) => label.trim().replace(/\s+/gu, ' ').normalize('NFC').toLocaleLowerCase('fr-FR');

/**
 * Conservative recovery when the structuring model returns a flat list:
 * explicit table/section markers must match distinct consecutive numbered
 * rows and the exact printed points. Never infer a group from title prefixes.
 */
export function restoreExplicitRubricGroups(
  criteria: RecoveredRubricCriterion[],
  transcriptions: readonly string[],
): RecoveredRubricCriterion[] {
  if (criteria.some(criterion => criterion.subcriteria?.length)) return criteria;
  const groups = new Map<string, { title: string; rows: Array<{ number: string; points: number }> }>();
  const markedNumbers = new Map<string, number>();
  for (const page of transcriptions) {
    for (const line of page.split('\n')) {
      const match = rowMarker.exec(line.trim());
      if (!match) continue;
      const title = match[1].trim().replace(/\s+/gu, ' ');
      if (!title) continue;
      const key = normalizeLabel(title);
      const number = match[2].toLowerCase();
      const group = groups.get(key) ?? { title, rows: [] };
      group.rows.push({ number, points: Number(match[3].replace(',', '.')) });
      groups.set(key, group);
      markedNumbers.set(number, (markedNumbers.get(number) ?? 0) + 1);
    }
  }
  const occurrences = new Map<string, number[]>();
  criteria.forEach(({ questionNumber }, index) => {
    if (questionNumber) occurrences.set(questionNumber, [...(occurrences.get(questionNumber) ?? []), index]);
  });
  const starts = new Map<number, { criterion: RecoveredRubricCriterion; count: number }>();
  for (const { title, rows } of groups.values()) {
    if (rows.length < 2) continue;
    const indexes = rows.map(({ number, points }) => {
      const found = occurrences.get(number);
      return markedNumbers.get(number) === 1 && found?.length === 1 && criteria[found[0]].maxPoints === points ? found[0] : -1;
    });
    const first = indexes[0];
    if (first < 0 || !indexes.every((index, offset) => index === first + offset)) continue;
    starts.set(first, {
      count: rows.length,
      criterion: { title, description: title, maxPoints: null, subcriteria: rows.map(({ points }, offset) => {
        const { title: childTitle, description, questionNumber } = criteria[first + offset];
        return { title: childTitle, description, questionNumber, maxPoints: points };
      }) },
    });
  }
  if (!starts.size) return criteria;
  const output: RecoveredRubricCriterion[] = [];
  for (let index = 0; index < criteria.length;) {
    const group = starts.get(index);
    output.push(group?.criterion ?? criteria[index]);
    index += group?.count ?? 1;
  }
  return output;
}
