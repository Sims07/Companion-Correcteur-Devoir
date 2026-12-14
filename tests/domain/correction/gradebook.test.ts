import { expect, it } from 'vitest';
import { categoryOffset, groupRows, locationOf, schoolYear } from '../../../src/correction/domain/gradebook.ts';

it('groups September to August without converting local dates to UTC', () => {
  expect(schoolYear('2026-08-31')).toBe('2025 – 2026');
  expect(schoolYear('2026-09-01')).toBe('2026 – 2027');
  expect(locationOf({})).toEqual({ level: 'Autre', year: 'Sans date', group: '', category: 'À classer' });
  expect(locationOf({ educationLevel: 'Université — Licence 2', classLabel: ' A ', assessmentType: 'TP' }))
    .toMatchObject({ level: 'L2', group: 'A', category: 'TP' });
});

it('matches students by exact label, independently of order, keeping zero, partial and missing grades distinct', () => {
  const rows = groupRows([
    { id: 'tp', rows: [{ label: 'Noa', total: 0 }, { label: 'Mia', total: null }] },
    { id: 'cc', rows: [{ label: 'Mia', total: 12 }, { label: 'Noah', total: 9 }] },
  ]);
  expect(rows.map(row => row.label)).toEqual(['Mia', 'Noa', 'Noah']);
  expect([...rows[0].marks]).toEqual([['tp', null], ['cc', 12]]);
  expect([...rows[1].marks]).toEqual([['tp', 0]]);
  expect(groupRows([{ id: 'ds', rows: [{ label: 'A', total: 3 }, { label: 'A', total: 4 }] }])).toHaveLength(2);
});

it('locates the moved assignment in the ordered destination, ignoring other categories', () => {
  const cohort = ['TP', 'TP', 'TP', 'TP', 'Examen final', 'À classer', 'TP', 'À classer']
    .map((category, i) => ({ profile: { id: String(i) }, category }));
  expect(categoryOffset(cohort, '5', 'TP')).toBe(4);
  expect(categoryOffset(cohort, '7', 'TP')).toBe(5);
});
