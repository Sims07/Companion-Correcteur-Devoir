import { prepareFinalReview, persistFinalCorrection } from '../../../correction/application/finalizeCorrection.ts';
import { describeExecution } from '../../../correction/domain/operationalConfiguration.ts';
import { resolveReviewedSubcriterion, type SubcriterionTeacherDecision } from '../../../correction/domain/subcriterionReview.ts';
import { rubricEvaluationSignature } from '../../../correction/domain/rubric.ts';
import { createDecisionMemoryEntries, fingerprintRubric, LOCAL_MEMORY_UPDATED_EVENT } from '../../../correction/domain/localMemory.ts';
import type { LocalCorrection, CorrectionArchiveSnapshot } from '../../../correction/domain/localCorrection.ts';
import { rubricAsJson } from '../rubric/rubricAsJson.ts';
import { getLocalMemoryCorrectionId } from '../diagnostics/localMemorySelection.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function createReviewFinalization({
  copyReview, reviewActions, correctionOverview, teacherWorkspace, reviewReadiness, workspaceRoute,
  queueWorkspace, correctionProgress, diagnosticHistory, rubricImportState, copyPages, services,
  correctionQueueService, notebookReview, copyNavigator,
}: Pick<WorkspaceBindings,
  'copyReview' | 'reviewActions' | 'correctionOverview' | 'teacherWorkspace' | 'reviewReadiness' |
  'workspaceRoute' | 'queueWorkspace' | 'correctionProgress' | 'diagnosticHistory' | 'rubricImportState' |
  'copyPages' | 'services' | 'correctionQueueService' | 'notebookReview' | 'copyNavigator'
>) {
  const {
    review, finalizeReviewAction, annotationGeneration, setReviewMessage, proposal, setReviewOverride,
    currentCorrectionId, archivedCorrections, studentIdentity, copyAnnotations, teacherQuestions,
    detectTeacherAnnotations, annotationInkColor, studentLabel, annotationWrite, foregroundDraft,
    setArchivedCorrections, setCurrentCorrectionId, setReview, setIsFinalized,
  } = copyReview;
  const { updateReview } = reviewActions;
  const {
    writtenOnly, activeBackgroundJob, writtenRubric, manualPart, currentCopyId, validation, finishInNotebook,
    copyNavigation,
  } = correctionOverview;
  const {
    rubric, foregroundExecution, assignmentTitle, activeAssignmentId, setTeacherStep, setCopyOverviewFilter,
    setCopyOverviewFilterTouched,
  } = teacherWorkspace;
  const { bulkEvidenceReview, flaggedCriteriaIds } = reviewReadiness;
  const { interfaceMode } = workspaceRoute;
  const { currentBackgroundJobId, setCurrentBackgroundJobId } = queueWorkspace;
  const { timingHistory, teacherAnnotations } = correctionProgress;
  const { currentTimingRecordId } = diagnosticHistory;
  const { question } = rubricImportState;
  const {
    images, originalImages, transcription, subjectImages, subjectTranscription, correctionMode,
    hasScientificDiagrams, scientificDiagramAnalysis, pageClassifications,
  } = copyPages;
  const { archiveService } = services;
  const { backgroundService } = correctionQueueService;
  const { returnToNotebook } = notebookReview;
  const { loadNextQueuedCopy } = copyNavigator;

  function verifySubcriterion(criterionId: string, subcriterionId: string, action: SubcriterionTeacherDecision) {
    const item = review.find((candidate) => candidate.criterionId === criterionId);
    if (!item) return;
    const next = resolveReviewedSubcriterion(item, subcriterionId, action);
    if (next === item) return;
    updateReview(criterionId, {
      subcriteria: next.subcriteria, teacherPoints: next.teacherPoints,
      assessmentStatus: next.assessmentStatus, decision: next.decision,
      questionForTeacher: next.questionForTeacher,
    });
  }

  function focusFirstReviewPoint() {
    document.querySelector<HTMLElement>('.review-card.is-flagged')?.focus();
  }

  async function finalizeReview(advanceToNextCopy = false, acceptWithoutReview = false) {
    await finalizeReviewAction.current(async () => {
    if (annotationGeneration.state.status === 'running') {
      setReviewMessage('Attendez la fin de la génération des annotations ou arrêtez-la avant de valider la correction.');
      return;
    }
    if (!proposal) {
      setReviewMessage('Aucune proposition à archiver. Lancez d’abord l’analyse de la copie.');
      return;
    }
    if (writtenOnly && activeBackgroundJob && rubricEvaluationSignature(activeBackgroundJob.rubric) !== rubricEvaluationSignature(writtenRubric)) {
      setReviewMessage('Le barème a changé. Relancez la correction avant de reporter les notes.');
      return;
    }
    const decision = prepareFinalReview({
      rubric: manualPart ? writtenRubric : rubric, review, bulkReview: bulkEvidenceReview?.review,
      flagged: flaggedCriteriaIds, teacher: interfaceMode === 'teacher', confirmed: acceptWithoutReview,
    });
    if (decision.status === 'invalid') {
      setReviewMessage(decision.message ?? 'Vérifiez les notes avant de valider la correction.');
      return;
    }
    if (decision.status === 'confirm') {
      setReviewOverride({ copyId: currentCopyId, advance: advanceToNextCopy });
      return;
    }
    const archivedReview = decision.review;
    const now = new Date().toISOString();
    const id = currentCorrectionId ?? `correction-${crypto.randomUUID()}`;
    const previous = archivedCorrections.find((item) => item.id === id);
    const execution = currentBackgroundJobId ? activeBackgroundJob?.executionSnapshot : foregroundExecution.current;
    const observed = currentBackgroundJobId ? activeBackgroundJob?.diagramFallbacks
      : timingHistory.find(item => item.id === currentTimingRecordId)?.execution?.diagramFallbacks;
    const snapshot: CorrectionArchiveSnapshot = {
      ...(execution ? { execution: describeExecution(execution, observed) } : {}),
      ...(currentTimingRecordId ? { timingTraceId: currentTimingRecordId } : {}),
      assignmentTitle: assignmentTitle.trim() || 'Devoir de biologie',
      studentIdentity,
      question,
      rubric: structuredClone(rubric),
      proposal: structuredClone(proposal),
      review: structuredClone(archivedReview),
      ...(writtenOnly ? { notebookTextOnly: true } : {}),
      copyAnnotations: structuredClone(copyAnnotations),
      teacherQuestions,
      images: structuredClone(images),
      originalImages: structuredClone(originalImages),
      detectTeacherAnnotations,
      annotationInkColor,
      teacherAnnotations,
      transcription,
      subjectImages: structuredClone(subjectImages),
      subjectTranscription,
      correctionMode,
      maximumPoints: validation.maximumPoints,
      hasScientificDiagrams,
      ...(scientificDiagramAnalysis ? { scientificDiagramAnalysis: structuredClone(scientificDiagramAnalysis) } : {}),
      ...(pageClassifications ? { scientificPageClassifications: structuredClone(pageClassifications) } : {}),
    };
    const correction: LocalCorrection = {
      id,
      label: studentLabel.trim() || images[0]?.fileName || `Copie du ${new Date(now).toLocaleDateString('fr-FR')}`,
      rubricTitle: rubric.title,
      rubricFingerprint: fingerprintRubric(rubric.title, rubricAsJson(rubric)),
      createdAt: previous?.createdAt ?? now,
      updatedAt: now,
      assignmentId: activeAssignmentId,
      ...(activeBackgroundJob?.regradeOfCorrectionId ? { previousCorrectionId: activeBackgroundJob.regradeOfCorrectionId } : {}),
      assignmentTitle: snapshot.assignmentTitle,
      snapshot,
    };
    try {
      await persistFinalCorrection(correction, {
        annotations: annotationWrite.current,
        save: value => archiveService.saveCorrection(value),
        complete: () => {
          if (currentBackgroundJobId) return backgroundService.markCompleted(currentBackgroundJobId);
          void foregroundDraft.discard().catch(() => undefined);
        },
      });
      const memoryCorrectionId = getLocalMemoryCorrectionId();
      const decisionEntries = createDecisionMemoryEntries({
        correctionId: memoryCorrectionId ?? id,
        rubricFingerprint: correction.rubricFingerprint,
        sourceCorrectionId: id,
        rubric,
        proposal,
        review,
        createdAt: now,
      });
      let savedDecisionCount = 0;
      let memorySaveFailed = decisionEntries.length > 0 && !memoryCorrectionId;
      if (memoryCorrectionId) {
        try {
          for (const entry of decisionEntries) {
            await archiveService.saveMemory(entry);
            savedDecisionCount += 1;
          }
        } catch {
          memorySaveFailed = decisionEntries.length > 0;
        }
      }
      if (savedDecisionCount > 0) window.dispatchEvent(new Event(LOCAL_MEMORY_UPDATED_EVENT));
      const saved = await (archiveService.listCorrectionSummaries?.() ?? archiveService.listCorrections());
      setArchivedCorrections(saved.filter((item) => Boolean(item.snapshot)));
      setCurrentCorrectionId(id);
      setReview(archivedReview);
      setIsFinalized(true);
      const memoryStatus = memorySaveFailed
        ? ` ${savedDecisionCount} décision(s) ont été conservées, mais la mémoire locale n’a pas pu être entièrement mise à jour.`
        : savedDecisionCount > 0
          ? ` ${savedDecisionCount} décision(s) ajustée(s) ou commentée(s) ont été conservées dans la mémoire locale pour les prochaines analyses de ce contexte.`
          : '';
      setReviewMessage(teacherQuestions.trim()
        ? `Correction enregistrée.${memoryStatus} Relisez les questions ouvertes avant de communiquer la note.`
        : `Correction enregistrée.${memoryStatus} Vous pourrez la retrouver dans « Corrections enregistrées ».`);
      if (finishInNotebook) {
        setCurrentBackgroundJobId(null);
        setTeacherStep('overview');
        returnToNotebook(id);
      } else if (advanceToNextCopy) {
        const nextToReview = copyNavigation.nextCopyToReview;
        if (nextToReview?.kind === 'job') {
          await loadNextQueuedCopy(nextToReview.id);
        } else {
          // The completed job is no longer the canonical address of this copy.
          setCurrentBackgroundJobId(null);
          setReviewMessage('Aucune autre copie à vérifier pour le moment.');
        }
      } else { setCopyOverviewFilter('completed'); setCopyOverviewFilterTouched(true); setTeacherStep('overview'); }
    } catch {
      setIsFinalized(false);
      setReviewMessage('La correction n’a pas pu être archivée dans le stockage local. Vérifiez l’espace disponible du navigateur puis réessayez.');
    }

    });
  }

  return {
    finalizeReview, verifySubcriterion, focusFirstReviewPoint,
  };
}
