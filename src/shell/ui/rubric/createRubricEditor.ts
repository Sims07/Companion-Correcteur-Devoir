import type { RubricCriterion } from '../../../correction/domain/rubric.ts';
import { type TimingRecord, timingHistoryLimit } from '../diagnostics/diagnosticTimings.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function createRubricEditor({
  correctionProgress, teacherWorkspace, copyReview, copyPages, rubricImportState, workspaceRoute, services,
  teacherModels,
}: Pick<WorkspaceBindings,
  'correctionProgress' | 'teacherWorkspace' | 'copyReview' | 'copyPages' | 'rubricImportState' | 'workspaceRoute' |
  'services' | 'teacherModels'
>) {
  const {
    pendingTeacherAnnotationReview, teacherAnnotationReviewDecisions, teacherAnnotationReviewResolver,
    setPendingTeacherAnnotationReview, setTeacherAnnotationReviewDecisions, setTeacherAnnotations,
    setTimingHistory,
  } = correctionProgress;
  const { setRubric, activeAssignmentId, assignmentTitle } = teacherWorkspace;
  const { setProposal, setReview, setTeacherQuestions } = copyReview;
  const { setScientificDiagramAnalysis, correctionMode } = copyPages;
  const {
    setExpandedCriterionId, setRubricImportMessage, setRubricImportFileName, setRubricImportEvents,
    setRubricImportVisionResponse, setRubricImportAnalysisResponse, setRubricImportProgress,
    setRubricFileImporting, setRubricImportTone, rubricImportAbortController, rubricImportDiagnosticRuns,
    setRubricImageImporting,
  } = rubricImportState;
  const { setError } = workspaceRoute;
  const { service } = services;
  const { teacherSettings, teacherVisionModel, teacherGenerationModel } = teacherModels;

  function finishTeacherAnnotationReview() {
    const decisions = pendingTeacherAnnotationReview.map((candidate) => ({
      id: candidate.id,
      confirmed: teacherAnnotationReviewDecisions[candidate.id] === true,
    }));
    const resolve = teacherAnnotationReviewResolver.current;
    teacherAnnotationReviewResolver.current = null;
    setPendingTeacherAnnotationReview([]);
    setTeacherAnnotationReviewDecisions({});
    resolve?.(decisions);
  }

  function updateCriterion(id: string, patch: Partial<RubricCriterion>) {
    if (patch.maxPoints !== undefined) patch = { ...patch, pointsPending: undefined };
    setRubric((current) => ({ ...current, criteria: current.criteria.map((criterion) => criterion.id === id ? { ...criterion, ...patch } : criterion) }));
    setProposal(null);
    setScientificDiagramAnalysis(null);
    setReview([]);
    setTeacherAnnotations('');
  }

  function addCriterion(title = 'Nouveau critère') {
    const id = `criterion-${crypto.randomUUID()}`;
    setExpandedCriterionId(id);
    setRubric((current) => ({ ...current, criteria: [...current.criteria, { id, title, description: '', maxPoints: 1 }] }));
    setScientificDiagramAnalysis(null);
  }

  async function importRubricFileFromInput(file: File | undefined) {
    if (!file) return;
    const extension = file.name.split('.').pop()?.toLowerCase();
    if (extension === 'pdf') {
      await importRubricImageFromInput(file);
      return;
    }
    setError('');
    setRubricImportMessage('');
    setRubricImportFileName(file.name);
    setRubricImportEvents([`Fichier sélectionné : ${file.name}`]);
    setRubricImportVisionResponse('');
    setRubricImportAnalysisResponse('');
    setRubricImportProgress({ stage: 'preparing', message: 'Lecture du fichier local…' });
    setRubricFileImporting(true);
    try {
      const imported = await service.importRubric(file);
      const total = imported.rubric.criteria.reduce((sum, criterion) => sum + criterion.maxPoints, 0);
      setRubric(imported.rubric);
      setScientificDiagramAnalysis(null);
      setProposal(null);
      setReview([]);
      setTeacherQuestions('');
      const summary = `Barème extrait : ${imported.rubric.criteria.length} critère(s), ${total} point(s) au total. Les critères sont affichés ci-dessous pour vérification et modification.`;
      setRubricImportProgress({ stage: 'complete', message: summary });
      setRubricImportEvents((events) => [...events, 'Lecture locale terminée.', summary]);
      setRubricImportTone(imported.warnings.length ? 'warning' : 'success');
      setRubricImportMessage(imported.warnings.length ? imported.warnings.join(' ') : summary);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Impossible d’importer ce barème localement.';
      setError(message);
      setRubricImportProgress({ stage: 'error', message });
      setRubricImportEvents((events) => [...events, `Échec : ${message}`]);
    } finally {
      setRubricFileImporting(false);
    }
  }

  async function importRubricImageFromInput(file: File | undefined) {
    const { endpoint, apiCompatible, apiKey, omitReasoningParameter, thinking: analysisThinking } = teacherSettings;
    const visionModel = teacherVisionModel;
    const generativeModel = teacherGenerationModel;
    if (!file) return;
    setError('');
    setRubricImportMessage('');
    setRubricImportFileName(file.name);
    setRubricImportEvents([`Fichier sélectionné : ${file.name}`]);
    setRubricImportVisionResponse('');
    setRubricImportAnalysisResponse('');
    setRubricImportProgress({ stage: 'preparing', message: 'Préparation du fichier et conversion des pages en images dans le navigateur…' });
    const abortController = new AbortController();
    rubricImportAbortController.current = abortController;
    rubricImportDiagnosticRuns.current = [];
    const importStartedAt = Date.now();
    let preparedPageCountForTrace = 0;
    let rubricImportSucceeded = false;
    setRubricImageImporting(true);
    try {
      if (!visionModel.trim()) throw new Error('Ouvrez les paramètres IA pour choisir un modèle de vision pour la lecture du barème.');
      if (!generativeModel.trim()) throw new Error('Choisissez un modèle génératif dans les paramètres IA pour préparer le barème. Le modèle décisionnel est réservé à la correction.');
      const prepared = await service.prepareFiles([file]);
      preparedPageCountForTrace = prepared.length;
      if (abortController.signal.aborted) throw new Error('Import du barème interrompu par l’enseignant.');
      if (prepared.length === 0) throw new Error('Aucune page du barème n’a pu être préparée.');
      const preparedMessage = `${prepared.length} page(s) préparée(s) en images. Envoi au modèle de vision « ${visionModel} »…`;
      setRubricImportProgress({ stage: 'preparing', message: preparedMessage, page: 0, totalPages: prepared.length });
      setRubricImportEvents((events) => [...events, preparedMessage]);
      const imported = await service.importRubricImage(prepared, { endpoint, apiCompatible, apiKey, omitReasoningParameter, visionModel, analysisModel: generativeModel, thinking: analysisThinking }, (progress) => {
        if (progress.diagnosticRun) rubricImportDiagnosticRuns.current.push(progress.diagnosticRun);
        setRubricImportProgress(progress);
        if (progress.rawResponse !== undefined && progress.rawResponseStage === 'vision') {
          setRubricImportVisionResponse((current) => {
            const pageLabel = `--- Page ${progress.page ?? 1} ---`;
            const entry = `${pageLabel}\n${progress.rawResponse}`;
            return current ? `${current}\n\n${entry}` : entry;
          });
        }
        if (progress.rawResponse !== undefined && progress.rawResponseStage === 'analysis') {
          setRubricImportAnalysisResponse(progress.rawResponse);
        }
        setRubricImportEvents((events) => events.at(-1) === progress.message ? events : [...events, progress.message]);
      }, abortController.signal);
      const total = imported.rubric.criteria.reduce((sum, criterion) => sum + criterion.maxPoints, 0);
      setRubric(imported.rubric);
      setScientificDiagramAnalysis(null);
      setProposal(null);
      setReview([]);
      setTeacherQuestions('');
      const summary = `Barème extrait : ${imported.rubric.criteria.length} critère(s), ${total} point(s) au total. Les critères sont affichés ci-dessous pour vérification et modification.`;
      setRubricImportProgress({ stage: 'complete', message: summary, page: prepared.length, totalPages: prepared.length });
      rubricImportSucceeded = true;
      setRubricImportEvents((events) => [...events, summary]);
      setRubricImportTone(imported.warnings.length ? 'warning' : 'success');
      setRubricImportMessage(imported.warnings.join(' ') || summary);
    } catch (cause) {
      const cancelled = abortController.signal.aborted;
      const message = cancelled ? 'Import interrompu. La lecture et l’extraction ont été arrêtées ; aucun nouveau barème n’a été appliqué.' : cause instanceof Error ? cause.message : 'Impossible d’extraire le barème avec le modèle de vision local.';
      if (cancelled) { setRubricImportTone('warning'); setRubricImportMessage(message); } else setError(message);
      setRubricImportProgress({ stage: cancelled ? 'cancelled' : 'error', message });
      setRubricImportEvents((events) => [...events, cancelled ? message : `Échec : ${message}`]);
    } finally {
      const runs = rubricImportDiagnosticRuns.current;
      if (runs.length > 0) {
        const readingMs = runs.filter((run) => run.kind === 'vision').reduce((sum, run) => sum + run.elapsedMs, 0);
        const analysisMs = runs.filter((run) => run.kind === 'model').reduce((sum, run) => sum + run.elapsedMs, 0);
        const record: TimingRecord = {
          id: `rubric-import-${crypto.randomUUID()}`,
          completedAt: new Date().toISOString(),
          visionModel,
          analysisModel: generativeModel,
          thinking: analysisThinking === true,
          correctionMode,
          pageCount: preparedPageCountForTrace,
          readingSeconds: readingMs / 1000,
          analysisSeconds: analysisMs / 1000,
          totalSeconds: Math.max(0, Date.now() - importStartedAt) / 1000,
          outcome: rubricImportSucceeded ? 'success' : 'error',
          source: 'rubric-import',
          modelScore: null,
          criterionScores: [],
          assignmentId: activeAssignmentId,
          assignmentTitle: assignmentTitle.trim() || 'Devoir sans titre',
          diagnosticStrategy: 'single',
          diagnosticRuns: runs,
        };
        setTimingHistory((current) => {
          const next = [record, ...current].slice(0, timingHistoryLimit);
          return next;
        });
      }
      rubricImportDiagnosticRuns.current = [];
      if (rubricImportAbortController.current === abortController) rubricImportAbortController.current = null;
      setRubricImageImporting(false);
    }
  }

  return {
    importRubricFileFromInput, importRubricImageFromInput, addCriterion, updateCriterion,
    finishTeacherAnnotationReview,
  };
}
