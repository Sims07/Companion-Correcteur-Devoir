import { subcriterionRationale } from './grading.ts';
import type { CorrectionArchiveSnapshot } from './localCorrection.ts';
import type { NotebookCopy, NotebookQuestion } from './voiceNotebook.ts';

export function lostPoints(copy: NotebookCopy, question: NotebookQuestion) {
  return Object.hasOwn(copy.points, question.id) && copy.points[question.id] < question.maxPoints;
}

export function notebookReview(snapshot: CorrectionArchiveSnapshot, copy: NotebookCopy, question: NotebookQuestion) {
  const id = question.parent?.id ?? question.id;
  const reviewed = snapshot.review.find(item => item.criterionId === id);
  const original = snapshot.proposal.criteria.find(item => item.criterionId === id);
  const child = reviewed?.subcriteria?.find(item => item.subcriterionId === question.subcriterionId);
  const initialChild = original?.subcriteria?.find(item => item.subcriterionId === question.subcriterionId);
  const source = question.subcriterionId ? initialChild : original;
  const current = question.subcriterionId ? child : reviewed;
  const proposed = source?.assessmentStatus === 'not-evaluated' || !Number.isFinite(source?.points) ? undefined : source?.points;
  const edited = copy.archivedCorrection?.manualQuestions.includes(question.id)
    || (question.subcriterionId ? child?.teacherPointEdited : reviewed?.decision === 'adjusted');
  const explanation = question.subcriterionId
    ? (initialChild && subcriterionRationale(initialChild)) || (child && subcriterionRationale(child))
    : original?.rationale?.trim() || reviewed?.rationale?.trim();
  const maximum = initialChild?.maxPoints ?? snapshot.rubric.criteria.find(item => item.id === id)?.maxPoints;
  const page = initialChild?.diagramAssessment?.pageNumber ?? original?.pageNumber ?? reviewed?.pageNumber;
  const available = !!current && current.assessmentStatus !== 'not-evaluated';
  return {
    explanation: available && proposed !== undefined ? explanation || undefined : undefined,
    comment: !question.subcriterionId ? reviewed?.teacherComment?.trim() : undefined,
    proposed, maximum, edited, page, available,
  };
}
