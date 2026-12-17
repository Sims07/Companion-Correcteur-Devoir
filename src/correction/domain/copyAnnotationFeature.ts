import { subcriterionRationale, type ReviewedCriterion } from './grading.ts';
import { getRubricSubcriteria, type Rubric } from './rubric.ts';
import { sumGradeScores } from '../../shared/domain/scorePrecision.ts';

export interface CopyPdfRubricRow {
  label: string;
  awarded: number | null;
  maximum: number;
  explanation?: string;
  subcriterion?: true;
}

const normalizeExplanation = (value: string) => value.trim().replace(/\s+/gu, ' ').toLocaleLowerCase('fr-FR');

/** Export only reviewed scores and student-facing explanations from this copy. */
export function copyPdfRubricRows(rubric: Rubric, reviewed: readonly ReviewedCriterion[],
  annotations: readonly CopyAnnotation[]): CopyPdfRubricRow[] {
  const includedNotes = new Map(annotations.flatMap((note, i) => note.excludedFromPdf
    ? [] : [[normalizeExplanation(note.message), i + 1] as const]));
  const explanation = (value?: string, fallbackPrefix = '') => {
    const normalized = value?.trim();
    if (!normalized) return;
    const noteNumber = includedNotes.get(normalizeExplanation(normalized));
    return noteNumber ? `Voir l’annotation ${noteNumber} sur la copie.` : fallbackPrefix + normalized;
  };
  return rubric.criteria.flatMap(criterion => {
    const result = reviewed.find(row => row.criterionId === criterion.id);
    const criteria = getRubricSubcriteria(criterion);
    if (!result) return [{
      label: [criterion.questionNumber, criterion.title].filter(Boolean).join(' · '),
      awarded: null, maximum: criterion.maxPoints, explanation: 'Non évalué dans cette correction.',
    }, ...criteria.map((child): CopyPdfRubricRow => ({
      label: child.title, awarded: null, maximum: child.maxPoints, subcriterion: true,
    }))];
    const awarded = result.assessmentStatus !== 'not-evaluated' && Number.isFinite(result.teacherPoints) ? result.teacherPoints : null;
    const adjusted = awarded !== null && (Math.abs(awarded - result.points) > 0.0001
      || result.subcriteria?.some(row => row.teacherPointEdited));
    const children = criteria.map(child => ({
      definition: child, result: result.subcriteria?.find(row => row.subcriterionId === child.id),
    }));
    const detailMatches = awarded !== null && children.every(child => child.result && child.result.assessmentStatus !== 'not-evaluated')
      && Math.abs(sumGradeScores(children.map(child => child.result!.points)) - awarded) < 0.0001;
    const comment = result.teacherComment?.trim();
    const parent: CopyPdfRubricRow = {
      label: [criterion.questionNumber, criterion.title].filter(Boolean).join(' · '),
      awarded, maximum: criterion.maxPoints,
      explanation: comment ? explanation(comment)
        : adjusted ? 'Note ajustée par le professeur.' : awarded !== null ? explanation(result.rationale) : undefined,
    };
    return [parent, ...children.map(({ definition, result: child }): CopyPdfRubricRow => ({
      label: definition.title, awarded: detailMatches && child && Number.isFinite(child.points) ? child.points : null,
      maximum: definition.maxPoints, subcriterion: true,
      explanation: !detailMatches || !child ? undefined
        : child.teacherPointEdited ? 'Note ajustée par le professeur.'
        : explanation(subcriterionRationale(child))
          || (child.verificationSource !== 'teacher' ? explanation(child.evidence, 'Élément relevé : ') : undefined),
    }))];
  });
}

/** UI preference, deliberately independent of the LLM model/profile. */
export const COPY_ANNOTATIONS_SETTING_KEY = 'companion-correcteur:copy-annotations-enabled:v1';

/** Only an explicit opt-in activates annotations (including for older users). */
export function parseCopyAnnotationsEnabled(stored: unknown): boolean {
  return stored === 'true';
}

export interface CopyAnnotationPlacement {
  pageNumber: number;
  /** Coordinates normalized against the displayed page, from 0 to 1000. */
  x: number;
  y: number;
}

export function copyAnnotationMessage(item: Pick<ReviewedCriterion, 'teacherComment' | 'annotationSuggestion'>): string {
  return (item.annotationSuggestion?.trim() || item.teacherComment.trim()).slice(0, MAX_COPY_ANNOTATION_LENGTH);
}

/** The UI—not the LLM—normalizes a teacher-selected location on the visible image. */
export function placementFromPageClick(
  pageNumber: number,
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
): CopyAnnotationPlacement | null {
  if (!Number.isInteger(pageNumber) || pageNumber < 1
    || ![clientX, clientY, rect.left, rect.top, rect.width, rect.height].every(Number.isFinite)
    || rect.width <= 0 || rect.height <= 0) return null;
  const x = Math.max(0, Math.min(1000, Math.round((clientX - rect.left) / rect.width * 1000)));
  const y = Math.max(0, Math.min(1000, Math.round((clientY - rect.top) / rect.height * 1000)));
  return { pageNumber, x, y };
}

export function isCopyAnnotationPlacement(value: unknown): value is CopyAnnotationPlacement {
  if (!value || typeof value !== 'object') return false;
  const placement = value as Record<string, unknown>;
  return Number.isInteger(placement.pageNumber) && (placement.pageNumber as number) > 0
    && Number.isInteger(placement.x) && (placement.x as number) >= 0 && (placement.x as number) <= 1000
    && Number.isInteger(placement.y) && (placement.y as number) >= 0 && (placement.y as number) <= 1000;
}

export type CopyAnnotationTone = 'positive' | 'improvement';

export function copyAnnotationToneLabel(tone: unknown): string {
  return tone === 'positive' ? 'Réussite' : tone === 'improvement' ? 'À améliorer' : 'Non qualifiée';
}

export interface CopyAnnotation {
  id: string;
  message: string;
  tone?: CopyAnnotationTone;
  criterionId?: string;
  placement?: CopyAnnotationPlacement;
  status: 'accepted' | 'suggested';
  /** Keep a remark in the workspace but leave it out of the student PDF. */
  excludedFromPdf?: boolean;
}

export type CopyAnnotationPage = { criterionId: string; pageNumber?: number };

export function resolveCopyAnnotationDisplay(annotation: CopyAnnotation, pages: number,
  criterionPages: readonly CopyAnnotationPage[] = []): { pageNumber: number; placement?: CopyAnnotationPlacement; general?: boolean } | undefined {
  if (pages < 1) return;
  if (isCopyAnnotationPlacement(annotation.placement) && annotation.placement.pageNumber <= pages) {
    return { pageNumber: annotation.placement.pageNumber, placement: annotation.placement };
  }
  const inferred = criterionPages.find((criterion) => criterion.criterionId === annotation.criterionId)?.pageNumber;
  if (inferred && Number.isInteger(inferred) && inferred >= 1 && inferred <= pages) return { pageNumber: inferred };
  return { pageNumber: pages, general: true };
}

export const MAX_COPY_ANNOTATION_LENGTH = 240;

export function restoreCopyAnnotations(saved: CopyAnnotation[] | undefined, review: readonly ReviewedCriterion[]): CopyAnnotation[] {
  if (saved) return saved;
  return review.flatMap((item) => {
    const message = item.teacherComment.trim() || item.annotationSuggestion?.trim();
    return message && isCopyAnnotationPlacement(item.annotationPlacement)
      ? [{ id: `legacy-${item.criterionId}`, message, criterionId: item.criterionId, placement: item.annotationPlacement, status: 'accepted' as const }]
      : [];
  });
}

export function placeAnnotationsAfterRotation(
  annotations: CopyAnnotation[], pageNumber: number, degrees: 90 | 180 | 270,
): CopyAnnotation[] {
  return annotations.map((annotation) => {
    const placement = annotation.placement;
    if (placement?.pageNumber !== pageNumber) return annotation;
    const { x, y } = placement;
    const point = degrees === 90 ? { x: 1000 - y, y: x }
      : degrees === 180 ? { x: 1000 - x, y: 1000 - y } : { x: y, y: 1000 - x };
    return { ...annotation, placement: { pageNumber, ...point } };
  });
}

export function placeAnnotationsAfterPageRemoval(annotations: CopyAnnotation[], pageNumber: number): CopyAnnotation[] {
  return annotations.map((annotation) => {
    const placement = annotation.placement;
    if (!placement || placement.pageNumber < pageNumber) return annotation;
    return { ...annotation, placement: placement.pageNumber === pageNumber ? undefined : { ...placement, pageNumber: placement.pageNumber - 1 } };
  });
}
