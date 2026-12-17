import { subcriterionRationale, type ReviewedCriterion } from '../../domain/grading.ts';
import type { SubcriterionTeacherDecision } from '../../domain/subcriterionReview.ts';
import { TeacherReviewAlert } from './TeacherReviewAlert.tsx';
import { usefulTeacherRationale } from '../../domain/teacherReviewCue.ts';
import { formatReviewPoints } from '../../domain/reviewEvidencePresentation.ts';
import { Button } from '../../../shared/ui/design-system/index.ts';
import './ReviewCriterionEvidence.css';

interface Props {
  criterion: ReviewedCriterion;
  title: string;
  rubricDescription?: string;
  pageNumber?: number;
  onShowPage?: () => void;
  onResolveSubcriterion: (subcriterionId: string, action: SubcriterionTeacherDecision) => void;
  disabled?: boolean;
}

/** Separate decisions the teacher must make from supporting material. */
export function ReviewCriterionEvidence({
  criterion, title, rubricDescription, pageNumber, onShowPage, onResolveSubcriterion, disabled = false,
}: Props) {
  const subcriteria = criterion.subcriteria ?? [];
  const pending = subcriteria.filter((entry) => entry.assessmentStatus === 'not-evaluated');
  const assessed = subcriteria.filter((entry) => entry.assessmentStatus !== 'not-evaluated');
  const deductions = assessed.filter((entry) => entry.points < entry.maxPoints);
  const question = criterion.questionForTeacher?.trim();
  const subcriterionQuestions = pending.map((entry) => entry.questionForTeacher?.trim()).filter(Boolean);
  const contextualQuestion = pending.length > 0 && question
    && !subcriterionQuestions.includes(question) && question !== subcriterionQuestions.join(' ; ') ? question : null;
  const rationale = usefulTeacherRationale(criterion.rationale, criterion.evidence, question);
  const annotation = criterion.annotationSuggestion?.trim();
  const evidence = criterion.evidence.trim();
  const description = rubricDescription?.trim();

  return <section className="review-evidence-spotlight" aria-label={`Vérification et détails du critère ${title}`}>
    {pending.length > 0 ? <div className="review-evidence-breakdown">
      <h4>{pending.length === 1 ? 'Sous-critère à trancher' : 'Sous-critères à trancher'}</h4>
      <ul>{pending.map((entry) => <li key={entry.subcriterionId} className="review-evidence-item is-pending">
        <div className="review-evidence-item-head">
          <strong>{entry.title}</strong>
          <span className="review-evidence-item-points">Proposition : {formatReviewPoints(entry.points)} / {formatReviewPoints(entry.maxPoints)} pt</span>
        </div>
        <p>{entry.questionForTeacher?.trim() || 'Vérifiez ce point sur la copie.'}</p>
        {!disabled && <div className="review-evidence-item-actions" role="group" aria-label={`Arbitrage du sous-critère ${entry.title}`}>
          <Button variant="secondary" onClick={() => onResolveSubcriterion(entry.subcriterionId, 'confirm')}>Confirmer {formatReviewPoints(entry.points)} pt</Button>
          {entry.points > 0 && <Button variant="secondary" onClick={() => onResolveSubcriterion(entry.subcriterionId, 'reject')}>Refuser · 0 pt</Button>}
        </div>}
      </li>)}</ul>
    </div> : deductions.length > 0 && <div className="review-evidence-breakdown">
      <h4>Points retirés dans ce critère</h4>
      <ul>{deductions.map((entry) => <li key={entry.subcriterionId} className="review-evidence-item-head">
        <strong>{entry.title}</strong>
        <span className="review-evidence-item-points">{formatReviewPoints(entry.points)} / {formatReviewPoints(entry.maxPoints)} pt</span>
      </li>)}</ul>
    </div>}
    {pageNumber !== undefined && onShowPage && <button type="button" className="evidence-location-button" onClick={onShowPage}>Ouvrir la page {pageNumber}</button>}
    {(evidence || description || subcriteria.length > 0 || contextualQuestion || rationale || annotation) && <details className="review-explanation review-evidence-details">
      <summary>Détails du barème et de l’analyse</summary>
      {contextualQuestion && <p><strong>Question sur le critère :</strong> {contextualQuestion}</p>}
      {description && <p className="review-rubric-context"><strong>Attendu du barème</strong><br />{description}</p>}
      {rationale && <p className="review-evidence-rationale">{rationale}</p>}
      {evidence && <p className="review-evidence-source">{evidence}</p>}
      {annotation && <><p className="annotation-suggestion-text">{annotation}</p><TeacherReviewAlert reasons={[]} rationale="" annotationSuggestion={annotation} /></>}
      {subcriteria.length > 0 && <ul className="review-evidence-list">{subcriteria.map((entry) => {
        const reason = subcriterionRationale(entry);
        return <li key={entry.subcriterionId}>
          <div className="review-evidence-item-head"><strong>{entry.title}</strong><span>{formatReviewPoints(entry.points)} / {formatReviewPoints(entry.maxPoints)} pt</span></div>
          {reason && <p>{reason}</p>}
          {entry.evidence.trim() && entry.evidence.trim() !== reason && <p>{entry.evidence.trim()}</p>}
          {entry.verificationSource === 'teacher' && <small className="review-evidence-verified">Vérifié par le professeur</small>}
      </li>; })}</ul>}
    </details>}
  </section>;
}
