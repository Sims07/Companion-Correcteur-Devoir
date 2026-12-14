export const assessmentTypes = ['Contrôle continu', 'TP', 'Examen final'] as const;
export type AssessmentType = typeof assessmentTypes[number];
export const levels = ['L1', 'L2', 'L3', 'M1', 'M2'];
export interface GradebookMetadata {
  educationLevel?: string;
  classLabel?: string;
  assessmentDate?: string;
  assessmentType?: AssessmentType;
}
export interface GradebookSelection {
  year: string;
  level: string;
  group: string;
  category: string;
  marks: boolean;
  /** Index of the correction to keep visible across resizes and view changes. */
  offset: number;
}
export function schoolYear(date?: string) {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return 'Sans date';
  const start = Number(date.slice(0, 4)) - (Number(date.slice(5, 7)) < 9 ? 1 : 0);
  return start + ' – ' + (start + 1);
}
export function locationOf(profile: GradebookMetadata) {
  const level = profile.educationLevel?.trim();
  const university = level?.match(/^Université — (Licence|Master) (\d)$/);
  return {
    year: schoolYear(profile.assessmentDate),
    level: university ? university[1][0] + university[2] : level || 'Autre',
    group: profile.classLabel?.trim() || '',
    category: assessmentTypes.find(value => value === profile.assessmentType) ?? 'À classer',
  };
}
export const gradebookPageSize = 5;

export function orderGradebookItems<T extends { profile: { assessmentDate?: string } }>(items: readonly T[]): T[] {
  return [...items].reverse().sort((a, b) => (b.profile.assessmentDate ?? '').localeCompare(a.profile.assessmentDate ?? ''));
}

export function categoryOffset(cohort: { profile: { id: string }; category: string }[], id: string, category: string) {
  const position = cohort.filter(item => item.profile.id === id || item.category === category)
    .findIndex(item => item.profile.id === id);
  return Math.max(0, position);
}

export function groupRows(columns: { id: string; rows: { label: string; total: number | null }[] }[]) {
  // Notebook copy IDs belong to one assignment. Only match exact, unambiguous labels.
  const rows = new Map<string, { label: string; marks: Map<string, number | null> }>();
  for (const column of columns) {
    const seen = new Set<string>();
    const repeated = new Set<string>();
    for (const { label } of column.rows) {
      if (seen.has(label)) repeated.add(label);
      seen.add(label);
    }
    column.rows.forEach(({ label, total }, index) => {
      const key = JSON.stringify(repeated.has(label) ? [label, column.id, index] : [label]);
      const row = rows.get(key) ?? { label, marks: new Map<string, number | null>() };
      row.marks.set(column.id, total);
      rows.set(key, row);
    });
  }
  return [...rows.values()].sort((a, b) => a.label.localeCompare(b.label, 'fr', { numeric: true }));
}
