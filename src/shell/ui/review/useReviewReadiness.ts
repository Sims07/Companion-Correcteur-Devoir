import { useEffect, useMemo } from 'react';
import { prepareBulkEvidenceReview, pendingReviewPoints } from '../../../correction/domain/reviewFinalization.ts';
import { getReviewFocus, hasUnreadableCopySignal } from '../../../correction/domain/reviewInsights.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function useReviewReadiness({
  copyReview, teacherWorkspace, correctionOverview, correctionProgress, copyPages, queueWorkspace,
  workspaceRoute, teacherModels, modelSettings,
}: Pick<WorkspaceBindings,
  'copyReview' | 'teacherWorkspace' | 'correctionOverview' | 'correctionProgress' | 'copyPages' |
  'queueWorkspace' | 'workspaceRoute' | 'teacherModels' | 'modelSettings'
>) {
  const { review, proposal, isFinalized, showOnlyFlagged, setShowOnlyFlagged } = copyReview;
  const { rubric, savingNotebookDraft, isScientificDiagramAssignment, foregroundExecution } = teacherWorkspace;
  const { unassessedCount, reviewRubric, activeBackgroundJob, validation } = correctionOverview;
  const { isAnalyzing } = correctionProgress;
  const { transcription, images, correctionMode, subjectImages, subjectTranscription } = copyPages;
  const { currentBackgroundJobId } = queueWorkspace;
  const { interfaceMode } = workspaceRoute;
  const {
    teacherExecution, teacherDiagramSettings, teacherGenerationModel, teacherConfigurationIssue,
  } = teacherModels;
  const { analysisModel, correctionMethod, visionModel } = modelSettings;

  const reviewFocus = useMemo(() => getReviewFocus(review, rubric.criteria), [review, rubric.criteria]);
  const { flaggedCriteriaIds, pendingSubcriterionCount, standaloneFlaggedCriterionCount, hasUnassessedReview } =
    useMemo(() => pendingReviewPoints(review, reviewFocus.flaggedCriteriaIds, unassessedCount), [review, reviewFocus, unassessedCount]);
  const reliableCriteriaCount = reviewFocus.reliableCriteriaIds.length;
  const bulkEvidenceReview = useMemo(() => hasUnassessedReview
    ? prepareBulkEvidenceReview(reviewRubric, review) : null, [hasUnassessedReview, reviewRubric, review]);
  const canFinalizeTeacherReview = Boolean(proposal && !isAnalyzing && !isFinalized && !savingNotebookDraft
    && (!hasUnassessedReview || bulkEvidenceReview) && review.length === reviewRubric.criteria.length);
  const canAcceptReviewInBulk = canFinalizeTeacherReview && (flaggedCriteriaIds.size > 0 || Boolean(bulkEvidenceReview));
  const shouldFocusExceptions = showOnlyFlagged && (flaggedCriteriaIds.size > 0 || !review.some((item) => item.reviewedByTeacher || item.acceptedWithoutReview)) && review.length === rubric.criteria.length;
  const orderedReviewCriteria = useMemo(() => [
    ...rubric.criteria.filter((criterion) => flaggedCriteriaIds.has(criterion.id)),
    ...rubric.criteria.filter((criterion) => !flaggedCriteriaIds.has(criterion.id)),
  ], [rubric.criteria, flaggedCriteriaIds]);
  const unreadableCopySignal = !isScientificDiagramAssignment && hasUnreadableCopySignal(transcription, images.length > 0);
  useEffect(() => { setShowOnlyFlagged(!isFinalized); }, [isFinalized, setShowOnlyFlagged]);
  const subjectReady = isScientificDiagramAssignment || correctionMode === 'integrated' || subjectImages.length > 0 || Boolean(subjectTranscription);
  const existingTeacherExecution = currentBackgroundJobId ? activeBackgroundJob?.executionSnapshot
    : images.length && !isFinalized ? foregroundExecution.current : undefined;
  const gradingModelsReady = interfaceMode === 'teacher' ? Boolean(existingTeacherExecution || teacherExecution) : Boolean(analysisModel.trim()
    && (isScientificDiagramAssignment ? correctionMethod === 'generative' : (correctionMethod === 'visual-decision' || visionModel.trim())));

  const setupChecks = [
    { label: 'Barème vérifié', detail: validation.valid ? `${validation.maximumPoints} points répartis sur ${rubric.criteria.length} critères` : 'Corrigez les points ou les critères signalés', ready: validation.valid },
    { label: 'Sujet prêt', detail: correctionMode === 'integrated' ? 'Questions intégrées aux pages de la copie' : subjectReady ? `${subjectImages.length} page(s) du sujet importée(s)` : 'Importez le sujet de référence', ready: subjectReady },
    { label: 'Copie importée', detail: images.length ? `${images.length} page(s) · une seule copie à la fois` : 'Ajoutez les pages d’un étudiant', ready: images.length > 0 },
    { label: 'IA configurée', detail: gradingModelsReady
      ? [`Modèle : ${isScientificDiagramAssignment ? teacherDiagramSettings.analysisModel : teacherGenerationModel}`,
        ...Object.values((existingTeacherExecution ?? teacherExecution)?.methods ?? {}).flatMap(selection =>
          typeof selection === 'object' && selection?.fallback ? [selection.fallback.reason + ' · repli opérationnel'] : [])].join(' · ')
      : teacherConfigurationIssue ?? 'Choisissez le modèle principal', ready: gradingModelsReady },
  ];

  return {
    existingTeacherExecution, bulkEvidenceReview, flaggedCriteriaIds, gradingModelsReady, subjectReady,
    setupChecks, canFinalizeTeacherReview, standaloneFlaggedCriterionCount, pendingSubcriterionCount,
    reliableCriteriaCount, unreadableCopySignal, shouldFocusExceptions, reviewFocus, orderedReviewCriteria,
    canAcceptReviewInBulk,
  };
}
