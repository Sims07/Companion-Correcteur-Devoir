import { describe, expect, it } from 'vitest';
import { pendingReviewPoints, prepareBulkEvidenceReview, validateReviewedCorrection } from '../../../src/correction/domain/reviewFinalization.ts';
import type { Rubric } from '../../../src/correction/domain/rubric.ts';
import type { ReviewedCriterion } from '../../../src/correction/domain/grading.ts';

const rubric: Rubric = { title: 'Évaluation de biologie', criteria: [
  { id: 'text', title: 'Mécanisme de la mitose', description: '', maxPoints: 2 },
  { id: 'diagram', title: 'Schéma de la cellule', description: '', maxPoints: 1.65 },
  { id: 'penalty', title: 'Malus explicite', description: '', maxPoints: -0.5 },
] };

const score = (criterionId: string, teacherPoints: number, assessmentStatus?: 'not-evaluated' | 'evaluated'): ReviewedCriterion => ({
  criterionId, points: 0, teacherPoints, rationale: '',
  evidence: 'Observé dans la copie', confidence: 'high', teacherComment: '', decision: 'accepted',
  ...(assessmentStatus ? { assessmentStatus } : {}),
});

const reviewed = [
  score('text', 1.5), score('diagram', 1.65), score('penalty', -0.25),
];

describe('validateReviewedCorrection — teacher archive safety', () => {
  it('accepts a complete, teacher-adjusted biology grade with an explicit negative malus', () => {
    expect(validateReviewedCorrection(rubric, reviewed)).toEqual({
      valid: true, total: 2.9, errors: [],
    });
  });

  it('rounds valid decimal totals deterministically to hundredths', () => {
    const corrected = reviewed.map((item) => item.criterionId === 'text'
      ? { ...item, teacherPoints: 0.1 + 0.2 } : item);
    expect(validateReviewedCorrection(rubric, corrected)).toMatchObject({
      valid: true, total: 1.7,
    });
  });

  it('keeps a real zero distinguishable from an unevaluated technical placeholder', () => {
    expect(validateReviewedCorrection(rubric, [score('text', 0), ...reviewed.slice(1)])).toMatchObject({ valid: true, total: 1.4 });
    const invalid = validateReviewedCorrection(rubric, [score('text', 0, 'not-evaluated'), ...reviewed.slice(1)]);
    expect(invalid.total).toBeNull();
    expect(invalid.errors[0]).toContain('Attribuez une note');
  });

  it.each([
    { label: 'positive criterion below zero', value: -0.01 },
    { label: 'positive criterion above maximum', value: 2.01 },
    { label: 'NaN', value: Number.NaN },
    { label: 'Infinity', value: Infinity },
  ])('refuses $label even when browser number-input constraints are bypassed', ({ value }) => {
    const invalid = validateReviewedCorrection(rubric, [score('text', value), ...reviewed.slice(1)]);
    expect(invalid.valid).toBe(false);
    expect(invalid.total).toBeNull();
  });

  it('rejects a penalty more negative than the teacher permits or a positive penalty', () => {
    for (const candidate of [-0.51, 0.01]) {
      expect(validateReviewedCorrection(rubric, [
        ...reviewed.slice(0, 2), score('penalty', candidate),
      ]).valid).toBe(false);
    }
  });

  it('rejects missing, unknown or duplicated rubric entries before archiving', () => {
    expect(validateReviewedCorrection(rubric, reviewed.slice(0, 2)).errors).toContain('Une note manque pour le critère « Malus explicite ».');
    expect(validateReviewedCorrection(rubric, [
      ...reviewed, score('unknown', 0),
    ]).errors[0]).toContain('Critère inconnu');
    expect(validateReviewedCorrection(rubric, [
      ...reviewed, score('text', 1),
    ]).errors[0]).toContain('plusieurs fois');
  });

  it('rejects a rubric edited into an inconsistent state before archive', () => {
    const altered = { ...rubric, criteria: [
      { ...rubric.criteria[0], maxPoints: Number.NaN },
      ...rubric.criteria.slice(1),
    ] };
    const validation = validateReviewedCorrection(altered, reviewed);
    expect(validation.valid).toBe(false);
    expect(validation.total).toBeNull();
    expect(validation.errors).toEqual(expect.arrayContaining([expect.stringContaining('nombre fini')]));
  });

  it('archives edited subcriteria only if they match the rubric and the teacher total', () => {
    const subcriteria = [
      { id: 'a', title: 'Observer', description: '', maxPoints: 1 },
      { id: 'b', title: 'Expliquer', description: '', maxPoints: 1 },
    ];
    const grouped: Rubric = { ...rubric, criteria: [{ ...rubric.criteria[0], subcriteria }] };
    const accepted: ReviewedCriterion = {
      ...score('text', 1.25), decision: 'adjusted', subcriteria: [
        { subcriterionId: 'a', title: 'Observer', evidence: '', maxPoints: 1, points: 0.75, teacherPointEdited: true },
        { subcriterionId: 'b', title: 'Expliquer', evidence: '', maxPoints: 1, points: 0.5 },
      ],
    };
    expect(validateReviewedCorrection(grouped, [accepted])).toMatchObject({ valid: true, total: 1.25 });
    expect(validateReviewedCorrection(grouped, [{ ...accepted, teacherPoints: 1.5 }]).errors[0]).toContain('points des sous-critères');
    expect(validateReviewedCorrection(grouped, [{ ...accepted, teacherPoints: 0.75, subcriteria: accepted.subcriteria!.slice(0, 1) }]).valid).toBe(false);
    expect(validateReviewedCorrection(grouped, [score('text', 1.5)]).valid).toBe(true);
  });

  it('does not require extra confirmations for valid model proposals accepted by default', () => {
    expect(validateReviewedCorrection(rubric, reviewed.map((item) => ({
      ...item, decision: 'accepted', teacherComment: '',
    })))).toMatchObject({ valid: true, total: 2.9 });
  });
});

describe('prepareBulkEvidenceReview', () => {
  const part = { id: 'a', title: 'Observer', description: '', maxPoints: 1 };
  const sibling = { id: 'b', title: 'Expliquer', description: '', maxPoints: 1 };
  const criterion = { ...rubric.criteria[0]!, subcriteria: [part, sibling] };
  const grouped = { ...rubric, criteria: [criterion, ...rubric.criteria.slice(1)] };
  const correct: ReviewedCriterion = {
    ...score('text', 1.25, 'not-evaluated'), points: 1.25, decision: 'pending',
    subcriteria: [
      { subcriterionId: 'a', title: 'Observer', points: 0.75, maxPoints: 1, evidence: 'Citation candidate.',
        rationale: 'Justification ciblée.', evidenceStatus: 'needs-review', assessmentStatus: 'not-evaluated',
        questionForTeacher: 'Vérifiez la preuve de « Mécanisme de la mitose / Observer » : citation absente, non littérale ou ne démontrant pas clairement l’attendu.' },
      { subcriterionId: 'b', title: 'Expliquer', points: 0.5, maxPoints: 1, evidence: 'Citation repérée.',
        assessmentStatus: 'evaluated', evidenceStatus: 'located', verificationSource: 'teacher' },
    ],
  };
  const others = reviewed.slice(1);
  it('counts flagged subcriteria without counting the parent twice', () => {
    expect(pendingReviewPoints([correct], ['text'], 0)).toEqual({
      flaggedCriteriaIds: new Set(['text']), pendingSubcriterionCount: 1,
      standaloneFlaggedCriterionCount: 0, hasUnassessedReview: true,
    });
  });

  it('accepts the same provisional values after explicit confirmation while preserving evidence provenance', () => {
    const ready = prepareBulkEvidenceReview(grouped, [correct, ...others]);
    expect(ready?.count).toBe(1);
    expect(ready?.review[0]).toMatchObject({
      acceptedWithoutReview: true, reviewedByTeacher: false, teacherPoints: 1.25, decision: 'accepted',
      subcriteria: [
        { assessmentStatus: 'evaluated', evidenceStatus: 'needs-review', points: 0.75, rationale: 'Justification ciblée.' },
        { assessmentStatus: 'evaluated', evidenceStatus: 'located', points: 0.5, verificationSource: 'teacher' },
      ],
    });
    expect(ready?.review[0]?.subcriteria?.[0]?.verificationSource).toBeUndefined();
    expect(ready?.review[0]?.subcriteria?.[1]).toBe(correct.subcriteria?.[1]);
    expect(validateReviewedCorrection(grouped, ready!.review)).toMatchObject({ valid: true, total: 2.65 });
    expect(correct.subcriteria?.[0]?.assessmentStatus).toBe('not-evaluated');
  });

  it.each([
    { points: 0 }, { points: 1.01 }, { points: NaN }, { points: Infinity },
    { maxPoints: 2 }, { subcriterionId: 'b' },
    { questionForTeacher: 'Relancer le modèle.' }, { evidenceStatus: undefined },
  ])('does not convert an abstention or an invalid leaf to a score: %j', patch => {
    const candidate = { ...correct, subcriteria: correct.subcriteria!.map((row, i) => i === 0 ? { ...row, ...patch } : row) };
    expect(prepareBulkEvidenceReview(grouped, [candidate, ...others])).toBeNull();
  });

  it('does not accept an inconsistent total, a missing note, a diagram abstention or a mixed incomplete review', () => {
    expect(prepareBulkEvidenceReview(grouped, [{ ...correct, teacherPoints: 1.5 }, ...others])).toBeNull();
    expect(prepareBulkEvidenceReview(grouped, [correct, others[0]!])).toBeNull();
    expect(prepareBulkEvidenceReview(grouped, [correct, { ...others[0]!, assessmentStatus: 'not-evaluated' }, others[1]!])).toBeNull();
    expect(prepareBulkEvidenceReview({ ...grouped, criteria: [{ ...criterion, analysisMode: 'scientific-diagram' }, ...grouped.criteria.slice(1)] },
      [correct, ...others])).toBeNull();
  });
});

describe('pendingReviewPoints', () => {
  it('excludes accepted questions and preserves unassessed ones even after confirmation', () => {
    const review = [
      { ...score('a', 1), reviewedByTeacher: true },
      { ...score('b', 1), acceptedWithoutReview: true },
      { ...score('c', 0, 'not-evaluated'), reviewedByTeacher: true },
    ];
    expect(pendingReviewPoints(review, ['a', 'b', 'c'], 1)).toEqual({
      flaggedCriteriaIds: new Set(['c']), standaloneFlaggedCriterionCount: 1,
      pendingSubcriterionCount: 0, hasUnassessedReview: true,
    });
  });
});
