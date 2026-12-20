import type { ReviewedCriterion } from '../domain/grading.ts';
import type { LocalCorrection } from '../domain/localCorrection.ts';
import type { Rubric } from '../domain/rubric.ts';
import { validateReviewedCorrection } from '../domain/reviewFinalization.ts';

export function prepareFinalReview(input: {
  rubric: Rubric;
  review: ReviewedCriterion[];
  bulkReview?: ReviewedCriterion[];
  flagged: ReadonlySet<string>;
  teacher: boolean;
  confirmed: boolean;
}) {
  const candidate = input.bulkReview ?? input.review;
  const validation = validateReviewedCorrection(input.rubric, candidate);
  if (!validation.valid) return { status: 'invalid', message: validation.errors[0] } as const;
  if (!input.confirmed && (input.bulkReview || (input.teacher && input.flagged.size))) {
    return { status: 'confirm' } as const;
  }
  const review = input.confirmed
    ? candidate.map(item => input.flagged.has(item.criterionId) ? { ...item, acceptedWithoutReview: true } : item)
    : input.review;
  return { status: 'ready', review } as const;
}

/** Never retire a queued copy or its draft before the local archive is durable. */
export async function persistFinalCorrection(correction: LocalCorrection, actions: {
  annotations: Promise<void>;
  save: (value: LocalCorrection) => Promise<unknown>;
  complete: () => void | Promise<void>;
}) {
  await actions.annotations;
  await actions.save(correction);
  await actions.complete();
}
