import type { ReviewedCriterion } from './grading.ts';
import { getRubricSubcriteria, type RubricCriterion } from './rubric.ts';
import { normalizeGradeScore, sumGradeScores } from '../../shared/domain/scorePrecision.ts';

export type SubcriterionTeacherDecision = 'confirm' | 'reject';

/**
 * The model's numeric proposal is provisional. Resolving one flagged
 * subcriterion does not silently accept its siblings, and a teacher can
 * explicitly reject a spurious positive point without regrading the criterion.
 */
export function resolveReviewedSubcriterion(
  reviewed: ReviewedCriterion,
  subcriterionId: string,
  action: SubcriterionTeacherDecision,
): ReviewedCriterion {
  if (!reviewed.subcriteria?.some((entry) => entry.subcriterionId === subcriterionId
    && entry.assessmentStatus === 'not-evaluated')) return reviewed;
  const subcriteria = reviewed.subcriteria.map((entry) => entry.subcriterionId !== subcriterionId
    ? entry
    : {
      ...entry, points: action === 'reject' ? 0 : entry.points,
      ...(action === 'reject' && entry.points !== 0 ? { rationale: undefined } : {}),
      assessmentStatus: 'evaluated' as const,
      verificationSource: 'teacher' as const,
      questionForTeacher: undefined,
    });
  const unresolved = subcriteria.filter((entry) => entry.assessmentStatus === 'not-evaluated');
  return {
    ...reviewed,
    subcriteria,
    teacherPoints: sumGradeScores(subcriteria.map((entry) => entry.points)),
    assessmentStatus: unresolved.length ? 'not-evaluated' : 'evaluated',
    decision: 'adjusted',
    questionForTeacher: unresolved.map((entry) =>
      entry.questionForTeacher || 'Vérifiez le sous-critère « ' + entry.title + ' ».').join(' ; ') || undefined,
  };
}

/** Manually entering a parent score means that the teacher explicitly takes
 * responsibility for the entire criterion. Do not leave hidden pending subitems. */
export function resolveManualCriterionOverride(reviewed: ReviewedCriterion): ReviewedCriterion {
  return {
    ...reviewed,
    assessmentStatus: 'evaluated',
    ...(reviewed.subcriteria ? { subcriteria: reviewed.subcriteria.map((entry) => ({
      ...entry, rationale: undefined, assessmentStatus: 'evaluated' as const,
      verificationSource: 'teacher' as const, questionForTeacher: undefined,
    })) } : {}),
    questionForTeacher: undefined,
  };
}

/** Historical aggregate overrides are not split or silently replaced. */
export function editableReviewedSubcriteria(reviewed: ReviewedCriterion, criterion: RubricCriterion) {
  const definitions = getRubricSubcriteria(criterion);
  const rows = reviewed.subcriteria;
  if (!definitions.length || !rows || rows.length !== definitions.length
    || sumGradeScores(definitions.map(row => row.maxPoints)) !== normalizeGradeScore(criterion.maxPoints)) return [];
  const matches = definitions.map(definition => rows.find(row => row.subcriterionId === definition.id));
  if (new Set(rows.map(row => row.subcriterionId)).size !== rows.length || matches.some((row, i) =>
    !row || row.maxPoints !== definitions[i].maxPoints || !Number.isFinite(row.points) || row.points < 0 || row.points > row.maxPoints)) return [];
  if (!rows.some(row => row.assessmentStatus === 'not-evaluated')
    && sumGradeScores(rows.map(row => row.points)) !== normalizeGradeScore(reviewed.teacherPoints)) return [];
  return matches.filter(row => row !== undefined);
}

export function editReviewedSubcriterionPoints(
  reviewed: ReviewedCriterion,
  criterion: RubricCriterion,
  subcriterionId: string,
  value: number,
): ReviewedCriterion {
  const row = editableReviewedSubcriteria(reviewed, criterion).find(item => item.subcriterionId === subcriterionId);
  if (!row || !Number.isFinite(value) || value < 0 || value > row.maxPoints) return reviewed;
  const points = normalizeGradeScore(value);
  if (points > row.maxPoints || (points === row.points && row.assessmentStatus !== 'not-evaluated')) return reviewed;
  const subcriteria = reviewed.subcriteria!.map(entry => entry.subcriterionId === subcriterionId ? {
    ...entry, points, ...(points !== entry.points ? { teacherPointEdited: true as const } : {}),
    assessmentStatus: 'evaluated' as const, verificationSource: 'teacher' as const, questionForTeacher: undefined,
  } : entry);
  const unresolved = subcriteria.filter(entry => entry.assessmentStatus === 'not-evaluated');
  return {
    ...reviewed, subcriteria,
    teacherPoints: sumGradeScores(subcriteria.map(entry => entry.points)),
    assessmentStatus: unresolved.length ? 'not-evaluated' : 'evaluated',
    decision: 'adjusted', reviewedByTeacher: false, acceptedWithoutReview: undefined,
    questionForTeacher: unresolved.length
      ? unresolved.map(entry => entry.questionForTeacher || 'Vérifiez le sous-critère « ' + entry.title + ' ».').join(' ; ')
      : row.assessmentStatus === 'not-evaluated' ? undefined : reviewed.questionForTeacher,
  };
}
