import type { ReviewedCriterion } from '../../src/correction/domain/grading.ts';
import { describe, expect, it } from 'vitest';
import { copyPdfRubricRows, copyAnnotationMessage, isCopyAnnotationPlacement, parseCopyAnnotationsEnabled, placementFromPageClick, restoreCopyAnnotations, resolveCopyAnnotationDisplay, placeAnnotationsAfterRotation, placeAnnotationsAfterPageRemoval } from '../../src/correction/domain/copyAnnotationFeature.ts';

describe('annotation feature flag and teacher placements', () => {
  it('is opt-in only, even for legacy or corrupt stored values', () => {
    expect([null, undefined, '', 'false', 'TRUE', '1', true].map(parseCopyAnnotationsEnabled)).toEqual(Array(7).fill(false));
    expect(parseCopyAnnotationsEnabled('true')).toBe(true);
  });

  it('prefills a remark independently of grading and falls back to a teacher comment', () => {
    expect(copyAnnotationMessage({ teacherComment: '', annotationSuggestion: ' Bon travail. ' })).toBe('Bon travail.');
    expect(copyAnnotationMessage({ teacherComment: ' Relire cette partie. ', annotationSuggestion: '' })).toBe('Relire cette partie.');
    expect(copyAnnotationMessage({ teacherComment: '' })).toBe('');
  });

  it('keeps new annotations independent and transforms their positions with the page', () => {
    const annotations = [{ id: 'one', message: 'Bravo', status: 'accepted' as const, placement: { pageNumber: 2, x: 100, y: 200 } }];
    expect(restoreCopyAnnotations(annotations, [])).toEqual(annotations);
    expect(restoreCopyAnnotations([], [])).toEqual([]);
    expect(placeAnnotationsAfterRotation(annotations, 2, 90)[0].placement).toEqual({ pageNumber: 2, x: 800, y: 100 });
    expect(placeAnnotationsAfterPageRemoval(annotations, 1)[0].placement?.pageNumber).toBe(1);
    expect(placeAnnotationsAfterPageRemoval(annotations, 2)[0].placement).toBeUndefined();
  });

  it('prefers a real anchor, otherwise the criterion page, then the last-page general margin', () => {
    const remark = { id: 'one', message: 'Bravo', status: 'suggested' as const, criterionId: 'crit' };
    const placement = { pageNumber: 1, x: 100, y: 200 };
    const criterionPages = [{ criterionId: 'crit', pageNumber: 2 }];
    expect(resolveCopyAnnotationDisplay({ ...remark, placement }, 3, criterionPages)).toEqual({ pageNumber: 1, placement });
    expect(resolveCopyAnnotationDisplay(remark, 3, criterionPages)).toEqual({ pageNumber: 2 });
    expect(resolveCopyAnnotationDisplay(remark, 1, criterionPages)).toEqual({ pageNumber: 1, general: true });
    expect(resolveCopyAnnotationDisplay(remark, 3)).toEqual({ pageNumber: 3, general: true });
    expect(resolveCopyAnnotationDisplay(remark, 0)).toBeUndefined();
  });

  it('normalizes original page clicks and rejects invalid coordinates', () => {
    const rect = { left: 100, top: 200, width: 400, height: 200 };
    expect(placementFromPageClick(2, 300, 300, rect)).toEqual({ pageNumber: 2, x: 500, y: 500 });
    expect(placementFromPageClick(2, 700, 100, rect)).toEqual({ pageNumber: 2, x: 1000, y: 0 });
    expect(placementFromPageClick(0, 300, 300, rect)).toBeNull();
    expect(placementFromPageClick(2, 300, 300, { ...rect, width: 0 })).toBeNull();
    expect(isCopyAnnotationPlacement({ pageNumber: 2, x: 500, y: 500 })).toBe(true);
    expect(isCopyAnnotationPlacement({ pageNumber: 2, x: 1001, y: 500 })).toBe(false);
  });
});

it('exports actual teacher marks, not mismatched child proposals or private evidence', () => {
  const review: ReviewedCriterion = {
    criterionId: 'q1', teacherPoints: 1, points: 2, decision: 'adjusted', teacherComment: 'En marge.',
    rationale: 'Justification pour la proposition initiale.', evidence: 'Preuve interne.', confidence: null,
    subcriteria: [{ subcriterionId: 'a', title: 'Sous-question', evidence: 'Preuve interne enfant.', points: 2, maxPoints: 2 }],
  };
  expect(copyPdfRubricRows({ title: 'Test', criteria: [
    { id: 'q1', title: 'Question 1', maxPoints: 2, description: '',
      subcriteria: [{ id: 'a', title: 'Sous-question', description: '', maxPoints: 2 }] },
    { id: 'q2', title: 'Non évaluée par ce mode', maxPoints: 2, description: '',
      subcriteria: [{ id: 'b', title: 'Sous-question non évaluée', maxPoints: 2, description: '' }] },
  ] }, [review], [{ id: 'one', status: 'accepted', message: 'En marge.' }])).toEqual([
    { label: 'Question 1', awarded: 1, maximum: 2, explanation: 'Voir l’annotation 1 sur la copie.' },
    { label: 'Sous-question', awarded: null, maximum: 2, subcriterion: true },
    { label: 'Non évaluée par ce mode', awarded: null, maximum: 2, explanation: 'Non évalué dans cette correction.' },
    { label: 'Sous-question non évaluée', awarded: null, maximum: 2, subcriterion: true },
  ]);
});

it('does not present the original reasoning for offsetting teacher changes', () => {
  const subcriteria = ['a', 'b'].map(id => ({ id, title: id, description: '', maxPoints: 2 }));
  const review: ReviewedCriterion = {
    criterionId: 'q1', teacherPoints: 2, points: 2, decision: 'adjusted', teacherComment: '',
    rationale: 'Justification pour les anciennes sous-notes.', evidence: '', confidence: null,
    subcriteria: subcriteria.map((row, i) => ({ subcriterionId: row.id, title: row.title, points: i === 0 ? 1.5 : 0.5,
      maxPoints: row.maxPoints, evidence: '', verificationSource: 'teacher', teacherPointEdited: true })),
  };
  expect(copyPdfRubricRows({ title: 'Test', criteria: [{ id: 'q1', title: 'Question', maxPoints: 4, description: '', subcriteria }] },
    [review], [])).toMatchObject([
    { awarded: 2, explanation: 'Note ajustée par le professeur.' },
    { awarded: 1.5 }, { awarded: 0.5 },
  ]);
});

it('exports the saved rationale, existing diagram detail, or explicitly labelled evidence on old copies', () => {
  const subcriteria = ['reason', 'diagram', 'legacy', 'edited'].map(id => ({
    id, title: id, description: '', maxPoints: 1,
  }));
  const review: ReviewedCriterion = {
    criterionId: 'q1', teacherPoints: 3, points: 3, decision: 'adjusted', teacherComment: '',
    rationale: 'Synthèse.', evidence: 'Constat.', confidence: 'high',
    subcriteria: [
      { subcriterionId: 'reason', title: 'reason', points: 1, maxPoints: 1, evidence: 'Preuve seule.', rationale: 'Attendu complètement démontré.' },
      { subcriterionId: 'diagram', title: 'diagram', points: 1, maxPoints: 1, evidence: 'Indice.', diagramAssessment: { rationale: 'Traits correctement reliés.', confidence: 'high' } },
      { subcriterionId: 'legacy', title: 'legacy', points: 1, maxPoints: 1, evidence: 'Ancien détail vu en revue.' },
      { subcriterionId: 'edited', title: 'edited', points: 0, maxPoints: 1, evidence: 'Ancienne preuve.', rationale: 'Ancienne justification.', teacherPointEdited: true },
    ],
  };
  const rows = copyPdfRubricRows({ title: 'Test', criteria: [{ id: 'q1', title: 'Question', maxPoints: 4, description: '', subcriteria }] },
    [review], []);
  expect(rows.slice(1).map(row => row.explanation)).toEqual([
    'Attendu complètement démontré.', 'Traits correctement reliés.',
    'Élément relevé : Ancien détail vu en revue.', 'Note ajustée par le professeur.',
  ]);
});
