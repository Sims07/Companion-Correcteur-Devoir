import { isModelEvaluationQuotaError } from '../../../evaluation/application/modelEvaluationService.ts';
import { toModelEvaluationSummary, getModelEvaluationStage, type ModelEvaluationRecord } from '../../../evaluation/domain/modelEvaluation.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function createEvaluationHistory({
  services, workspaceRoute, evaluationWorkspace, teacherWorkspace, copyPages, rubricImportState,
}: Pick<WorkspaceBindings,
  'services' | 'workspaceRoute' | 'evaluationWorkspace' | 'teacherWorkspace' | 'copyPages' | 'rubricImportState'
>) {
  const { evaluationService } = services;
  const { setError } = workspaceRoute;
  const {
    historyOpenGeneration, setModelEvaluationResults, setEvaluationStageMode, setEvaluationWorkspaceStep,
    setSuggestedEvaluationComparisonIds, setEvaluationArchiveStatus, sessionOnlyEvaluationIds,
    setPendingEvaluationArchive, setEvaluationArchiveError, updateEvaluationHistory, setSessionEvaluations,
  } = evaluationWorkspace;
  const { setRubric } = teacherWorkspace;
  const {
    setImages, setTranscription, setCorrectionMode, setSubjectImages, setSubjectTranscription,
  } = copyPages;
  const { setQuestion } = rubricImportState;

  function openModelEvaluationHistoryRecord(record: ModelEvaluationRecord) {
    if (record.imagesDeferred) {
      // History contains the grades and image fingerprints; the original pages
      // are read only when a teacher opens the stored experiment.
      if (!evaluationService.get) {
        setError('Impossible de charger les images de cet essai archivé.');
        return;
      }
      const generation = ++historyOpenGeneration.current;
      void evaluationService.get(record.id).then((full) => {
        if (generation !== historyOpenGeneration.current) return;
        if (full) openModelEvaluationHistoryRecord(full);
        else setError('Cet essai archivé est introuvable sur cet appareil.');
      }).catch(() => { if (generation === historyOpenGeneration.current) setError('Impossible de charger cet essai depuis le stockage local.'); });
      return;
    }
    setModelEvaluationResults(record.results);
    setRubric(structuredClone(record.rubricSnapshot));
    setImages(structuredClone(record.images));
    setTranscription(record.referenceTranscription ?? record.results.find((result) => result.transcription)?.transcription ?? null);
    setQuestion(record.question);
    setCorrectionMode(record.correctionMode);
    setSubjectImages(structuredClone(record.subjectImages));
    setSubjectTranscription(record.subjectTranscription);
    setEvaluationStageMode(getModelEvaluationStage(record));
    setEvaluationWorkspaceStep('results');
    setSuggestedEvaluationComparisonIds(null);
    setEvaluationArchiveStatus(sessionOnlyEvaluationIds.includes(record.id) ? 'failed' : record.originalImagesArchived === false ? 'without-images' : 'saved');
    setPendingEvaluationArchive(sessionOnlyEvaluationIds.includes(record.id) ? record : null);
    setEvaluationArchiveError(sessionOnlyEvaluationIds.includes(record.id) ? 'Cet essai n’a pas été sauvegardé : il disparaîtra au rechargement de la page.' : '');
  }

  async function persistModelEvaluationRecord(record: ModelEvaluationRecord) {
    setEvaluationArchiveStatus('saving');
    setEvaluationArchiveError('');
    try {
      const outcome = await evaluationService.save(record);
      const summary = toModelEvaluationSummary(outcome.record);
      updateEvaluationHistory((current) => [summary, ...current.filter((item) => item.id !== summary.id)].sort((left, right) => right.completedAt.localeCompare(left.completedAt)));
      setSessionEvaluations((current) => current.filter((item) => item.id !== outcome.record.id));
      setPendingEvaluationArchive(null);
      setEvaluationArchiveStatus(outcome.imagesOmitted ? 'without-images' : 'saved');
    } catch (cause) {
      // Keep the completed run available for comparisons *in this session*.
      // Do not pretend that it was successfully persisted.
      setSessionEvaluations((current) => [record, ...current.filter((item) => item.id !== record.id)].sort((left, right) => right.completedAt.localeCompare(left.completedAt)));
      setPendingEvaluationArchive(record);
      setEvaluationArchiveStatus('failed');
      const reason = cause instanceof Error ? (cause.name + (cause.message ? ' : ' + cause.message : '')) : String(cause);
      setEvaluationArchiveError((isModelEvaluationQuotaError(cause)
        ? 'Le stockage local est plein. Libérez de l’espace puis réessayez.'
        : 'Le navigateur n’a pas pu enregistrer cet essai.') + ' Détail : ' + reason + '. Les résultats restent dans cette session, y compris dans Analyse & historique, mais seront perdus au rechargement.');
    }
  }

  return {
    persistModelEvaluationRecord, openModelEvaluationHistoryRecord,
  };
}
