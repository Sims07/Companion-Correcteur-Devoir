import type { ReviewedCriterion } from '../../../correction/domain/grading.ts';
import { resolveManualCriterionOverride } from '../../../correction/domain/subcriterionReview.ts';
import { markGroupConfirmedCriterionModified, type ReviewTraceMetrics } from '../../../correction/domain/reviewMetrics.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function createReviewActions({ diagnosticHistory, correctionProgress, copyReview }: Pick<WorkspaceBindings, 'diagnosticHistory' | 'correctionProgress' | 'copyReview'>) {
  const { currentTimingRecordId } = diagnosticHistory;
  const { setTimingHistory } = correctionProgress;
  const { setIsFinalized, setReviewMessage, setReview } = copyReview;

  function updateCurrentReviewTraceMetrics(update: (metrics: ReviewTraceMetrics) => ReviewTraceMetrics) {
    if (!currentTimingRecordId) return;
    setTimingHistory((current) => {
      const next = current.map((record) => record.id === currentTimingRecordId && record.reviewMetrics
        ? { ...record, reviewMetrics: update(record.reviewMetrics) }
        : record);
      return next;
    });
  }

  function confirmReview(item: ReviewedCriterion) {
    updateReview(item.criterionId, { decision: item.decision === 'adjusted' ? 'adjusted' : 'accepted', reviewedByTeacher: true, acceptedWithoutReview: undefined });
    requestAnimationFrame(() => {
      const next = document.querySelector<HTMLElement>('.review-card.is-flagged')
        ?? document.querySelector<HTMLElement>('.copy-review-validation-bar button');
      next?.focus();
    });
  }

  function updateReview(id: string, patch: Partial<ReviewedCriterion>) {
    setIsFinalized(false);
    setReviewMessage('');
    if (patch.teacherPoints !== undefined || patch.teacherComment !== undefined || patch.decision !== undefined) {
      updateCurrentReviewTraceMetrics((metrics) => markGroupConfirmedCriterionModified(metrics, id));
    }
    setReview((current) => current.map((item) => item.criterionId === id
      ? patch.teacherPoints !== undefined && !patch.subcriteria
        ? resolveManualCriterionOverride({ ...item, acceptedWithoutReview: undefined, ...patch })
        : { ...item, ...patch }
      : item));
  }

  return {
    updateReview, confirmReview,
  };
}
