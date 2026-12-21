import type { ReviewedCriterion } from './grading.ts';
import { getRubricSubcriteria, validateRubric, type Rubric } from './rubric.ts';
import { normalizeGradeScore, sumGradeScores } from '../../shared/domain/scorePrecision.ts';
import { editableReviewedSubcriteria } from './subcriterionReview.ts';

import { gradingEvidenceReviewQuestion } from './gradingEvidenceAudit.ts';

export interface ReviewedCorrectionValidation {
  valid: boolean;
  /** A complete score; never a partial estimate or a surrogate zero. */
  total: number | null;
  errors: string[];
}

/**
 * Final teacher decisions are authoritative, but cannot create points outside
 * the current rubric. No model output, draft or browser input constraint may
 * bypass this check before a correction is archived.
 */
export function validateReviewedCorrection(
  rubric: Rubric,
  reviewed: readonly ReviewedCriterion[],
): ReviewedCorrectionValidation {
  const errors: string[] = [...validateRubric(rubric).errors];
  const expected = new Map(rubric.criteria.map((criterion) => [criterion.id, criterion]));
  const seen = new Set<string>();

  if (!rubric.criteria.length || expected.size !== rubric.criteria.length) {
    errors.push('Le barème doit contenir des critères identifiables et uniques.');
  }
  for (const item of reviewed) {
    const criterion = expected.get(item.criterionId);
    if (!criterion) {
      errors.push(`Critère inconnu dans la correction : « ${item.criterionId} ».`);
      continue;
    }
    if (seen.has(item.criterionId)) {
      errors.push(`Le critère « ${criterion.title} » a été évalué plusieurs fois.`);
      continue;
    }
    seen.add(item.criterionId);
    if (item.assessmentStatus === 'not-evaluated' || item.subcriteria?.some((entry) => entry.assessmentStatus === 'not-evaluated')) {
      errors.push(`Attribuez une note au critère « ${criterion.title} » avant de valider.`);
      continue;
    }
    if (item.subcriteria?.some(row => row.teacherPointEdited) && !editableReviewedSubcriteria(item, criterion).length) {
      errors.push(`Le total ou les points des sous-critères de « ${criterion.title} » ne correspondent pas au barème.`);
      continue;
    }
    const minimum = Math.min(0, criterion.maxPoints);
    const maximum = Math.max(0, criterion.maxPoints);
    if (!Number.isFinite(item.teacherPoints) || item.teacherPoints < minimum || item.teacherPoints > maximum) {
      errors.push(`La note du critère « ${criterion.title} » doit être comprise entre ${minimum} et ${maximum}.`);
    }
  }
  for (const criterion of rubric.criteria) {
    if (!seen.has(criterion.id)) errors.push(`Une note manque pour le critère « ${criterion.title} ».`);
  }
  if (errors.length) return { valid: false, total: null, errors };
  return { valid: true, total: sumGradeScores(reviewed.map((item) => item.teacherPoints)), errors: [] };
}


/**
 * Preview a teacher's explicit acceptance of provisional points whose only
 * blocker is the local textual evidence audit. Never accept a missing score,
 * generic abstention or numerical inconsistency. The outgoing review keeps the
 * evidence warning and does not claim the teacher inspected individual proofs.
 */
export function prepareBulkEvidenceReview(rubric: Rubric, reviewed: readonly ReviewedCriterion[]) {
  let count = 0;
  let blocked = false;
  const review = reviewed.map(item => {
    const pending = item.subcriteria?.filter(row => row.assessmentStatus === 'not-evaluated') ?? [];
    if (!pending.length) return item;
    const criterion = rubric.criteria.find(row => row.id === item.criterionId);
    if (!criterion || criterion.analysisMode === 'scientific-diagram') {
      blocked = true;
      return item;
    }
    const scored = editableReviewedSubcriteria(item, criterion);
    const definitions = getRubricSubcriteria(criterion);
    if (!scored.length || sumGradeScores(scored.map(row => row.points)) !== normalizeGradeScore(item.teacherPoints)
      || pending.some(row => {
        const definition = definitions.find(def => def.id === row.subcriterionId);
        return !definition || row.points <= 0 || row.evidenceStatus !== 'needs-review'
          || row.questionForTeacher !== gradingEvidenceReviewQuestion(criterion, definition);
      })) {
      blocked = true;
      return item;
    }
    count += pending.length;
    return {
      ...item,
      acceptedWithoutReview: true,
      reviewedByTeacher: false,
      assessmentStatus: 'evaluated' as const,
      decision: item.decision === 'pending' ? 'accepted' as const : item.decision,
      subcriteria: item.subcriteria?.map(row => row.assessmentStatus === 'not-evaluated'
        ? { ...row, assessmentStatus: 'evaluated' as const }
        : row),
    };
  });
  return count && !blocked && validateReviewedCorrection(rubric, review).valid ? { count, review } : null;
}

/** Resolved questions no longer count as exceptions. Unassessed parts remain
 * visible even when the parent question has already been checked. */
export function pendingReviewPoints(review: readonly ReviewedCriterion[], flagged: readonly string[], unassessedCount: number) {
  const resolved = new Set(review
    .filter(item => (item.reviewedByTeacher || item.acceptedWithoutReview) && item.assessmentStatus !== 'not-evaluated')
    .map(item => item.criterionId));
  const flaggedCriteriaIds = new Set(flagged.filter(id => !resolved.has(id)));
  let pendingSubcriterionCount = 0;
  let standaloneFlaggedCriterionCount = 0;
  let hasUnassessedReview = unassessedCount > 0;
  for (const item of review) {
    const pending = item.subcriteria?.filter(part => part.assessmentStatus === 'not-evaluated').length ?? 0;
    if (pending) hasUnassessedReview = true;
    if (!flaggedCriteriaIds.has(item.criterionId)) continue;
    if (!pending) standaloneFlaggedCriterionCount++;
    pendingSubcriterionCount += pending;
  }
  return { flaggedCriteriaIds, pendingSubcriterionCount, standaloneFlaggedCriterionCount, hasUnassessedReview };
}
