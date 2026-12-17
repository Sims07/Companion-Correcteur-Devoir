import { describe, expect, it } from 'vitest';
import { restoreExplicitRubricGroups } from '../../../src/correction/adapters/ai/rubricExplicitGroups.ts';

const row = (questionNumber: string, title: string, maxPoints: number) => ({
  questionNumber, title, maxPoints, description: 'Attendu de ' + title,
});

describe('explicit rubric groups', () => {
  const criteria = [row('3', 'Observer', 0.75), row('4', 'Expliquer', 1.5), row('5', 'Conclusion', 1)];
  const structure = [
    'GROUPE_BARÈME | Analyse | 3 | 0,75',
    'GROUPE_BARÈME | Analyse | 4 | 1,50\nTOTAL PAR PARTIE Analyse : 2,25 points',
  ];

  it('restores a theme across two pages without counting its total twice', () => {
    expect(restoreExplicitRubricGroups(criteria, structure)).toEqual([
      { title: 'Analyse', description: 'Analyse', maxPoints: null, subcriteria: criteria.slice(0, 2) },
      criteria[2],
    ]);
  });

  it('keeps repeated prefixes flat unless the table explicitly marks a relationship', () => {
    const flat = [row('1', 'Analyse du texte', 1), row('2', 'Analyse de l’image', 2)];
    expect(restoreExplicitRubricGroups(flat, ['Analyse du texte — Analyse de l’image'])).toBe(flat);
  });

  it('does not group mismatched, repeated, incomplete or non-consecutive items', () => {
    expect(restoreExplicitRubricGroups(criteria, [structure[0], structure[1].replace('1,50', '2,50')])).toBe(criteria);
    expect(restoreExplicitRubricGroups(criteria, [structure[0], structure[1], 'GROUPE_BARÈME | Autre | 3 | 0,75'])).toBe(criteria);
    expect(restoreExplicitRubricGroups(criteria, [...structure, 'GROUPE_BARÈME | Analyse | 6 | 1'])).toBe(criteria);
    expect(restoreExplicitRubricGroups(criteria, [structure[0], 'GROUPE_BARÈME | Analyse | 5 | 1'])).toBe(criteria);
  });

  it('does not alter a hierarchy already emitted by the model', () => {
    const existing = [{ title: 'Autre', description: '', maxPoints: null, subcriteria: criteria }];
    expect(restoreExplicitRubricGroups(existing, structure)).toBe(existing);
  });
});
