import { assignmentProfilesKey, type AssignmentProfile } from '../useAssignmentWorkspace.ts';
import { stageBatchRegrading } from '../../../correction/application/stageBatchRegrading.ts';
import { rubricEvaluationSignature, validateRubric, type RubricCriterion } from '../../../correction/domain/rubric.ts';
import { partitionScientificRubric } from '../../../correction/domain/scientificRubricRouting.ts';
import type { LocalCorrection } from '../../../correction/domain/localCorrection.ts';
import { createRegradingJob, planBatchRegrading } from '../../../correction/application/regradingJob.ts';
import { buildAssignmentContext } from '../../../correction/domain/assignmentContext.ts';
import { directDiagramAssignmentIssue } from '../../../correction/application/directScientificDiagramCorrection.ts';
import { alignNotebookQuestions, notebookQuestions } from '../../../correction/domain/notebookRoster.ts';
import { matchesNotebookSource, validNotebookQuestions } from '../../../correction/domain/voiceNotebook.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function createRegrading({
  teacherWorkspace, copyReview, rubricImportState, correctionProgress, queueWorkspace, services, copyPages,
  teacherModels, workspaceRoute, correctionQueueService, correctionOverview, copyRelease, copyNavigator,
}: Pick<WorkspaceBindings,
  'teacherWorkspace' | 'copyReview' | 'rubricImportState' | 'correctionProgress' | 'queueWorkspace' | 'services' |
  'copyPages' | 'teacherModels' | 'workspaceRoute' | 'correctionQueueService' | 'correctionOverview' |
  'copyRelease' | 'copyNavigator'
>) {
  const {
    assignmentProfiles, setAssignmentProfiles, activeAssignmentId, rubric, setRubric, setCopyOverviewNotice,
    setCopyOverviewFilterTouched, setCopyOverviewFilter, isScientificDiagramAssignment, setAssignmentKind,
  } = teacherWorkspace;
  const {
    isFinalized, currentCorrectionId, setAssignmentInstructionDraft, setProposal, setReview,
    assignmentInstructionDraft, regradingCorrectionId, batchRegradeCancellation,
    archivedCorrectionsForActiveAssignment, annotationWrite, setRegradingCorrectionId, setReviewMessage,
  } = copyReview;
  const { setQuestion } = rubricImportState;
  const { busy, setTeacherAnnotations, isAnalyzing } = correctionProgress;
  const {
    isStartingSeriesCorrectionsRef, isPreparingSeriesCopies, setIsStartingSeriesCorrections, loadFullQueuedJob,
    autoBackgroundCorrection,
  } = queueWorkspace;
  const { voiceNotebook, archiveService } = services;
  const { setScientificDiagramAnalysis, setCorrectionMode, setHasScientificDiagrams } = copyPages;
  const {
    teacherExecution, teacherConfigurationIssue, teacherDiagramSettings, teacherSettings, teacherRunSettings,
  } = teacherModels;
  const { setError } = workspaceRoute;
  const { backgroundService } = correctionQueueService;
  const { fromNotebook } = correctionOverview;
  const { restoreCurrentAssignmentSettings } = copyRelease;
  const { loadNextQueuedCopy } = copyNavigator;

  function saveAssignmentInstruction(profile: AssignmentProfile, value: string) {
    const next = assignmentProfiles.map(item => item.id === profile.id ? { ...item, question: value } : item);
    window.localStorage.setItem(assignmentProfilesKey, JSON.stringify(next));
    setAssignmentProfiles(next);
    if (!(isFinalized && currentCorrectionId)) setQuestion(value);
  }

  function openAssignmentInstruction() {
    const profile = assignmentProfiles.find(item => item.id === activeAssignmentId);
    if (profile) setAssignmentInstructionDraft({ assignmentId: profile.id, value: profile.question });
  }

  function appendQuestionToGradedAssignment(fields: Pick<RubricCriterion, 'title' | 'description' | 'maxPoints'>) {
    if (busy || isStartingSeriesCorrectionsRef.current) throw new Error('Attendez la fin de la correction en cours.');
    const saved = voiceNotebook?.load(activeAssignmentId) ?? null;
    const existing = notebookQuestions(rubric.criteria, saved);
    const numbers = new Set(existing.map((item, index) => item.numero ?? String(index + 1)));
    let number = rubric.criteria.length + 1;
    while (numbers.has(String(number))) number += 1;
    const next = { ...rubric, criteria: [...rubric.criteria, {
      ...fields, id: `criterion-${crypto.randomUUID()}`, questionNumber: String(number),
    }] };
    const questions = notebookQuestions(next.criteria, saved);
    if (!validNotebookQuestions(questions)) {
      throw new Error('Vérifiez les numéros, les intitulés et les points. Le carnet accepte au plus 100 questions à noter.');
    }
    const validation = validateRubric(next);
    if (!validation.valid) throw new Error(validation.errors.join(' '));
    if (saved && !matchesNotebookSource(alignNotebookQuestions(saved, questions), questions)) {
      throw new Error('Le carnet et le barème ne correspondent plus. Aucun changement n’a été enregistré.');
    }
    const profiles = assignmentProfiles.map(item => item.id === activeAssignmentId ? { ...item, rubric: next } : item);
    try { window.localStorage.setItem(assignmentProfilesKey, JSON.stringify(profiles)); }
    catch { throw new Error('Impossible d’enregistrer le barème sur cet appareil.'); }
    setAssignmentProfiles(profiles);
    setRubric(next);
    setProposal(null); setReview([]); setScientificDiagramAnalysis(null); setTeacherAnnotations('');
  }

  async function applyAssignmentInstruction(regrade: boolean) {
    const draft = assignmentInstructionDraft;
    const profile = assignmentProfiles.find(item => item.id === draft?.assignmentId && item.id === activeAssignmentId);
    if (!draft || !profile || isStartingSeriesCorrectionsRef.current) return;
    if (regrade && (isAnalyzing || isPreparingSeriesCopies || regradingCorrectionId)) return;
    const value = draft.value.trim();
    const updateError = (error: string) => setAssignmentInstructionDraft(current =>
      current?.assignmentId === profile.id ? { ...current, error } : current);
    if (regrade) {
      const validation = validateRubric(profile.rubric);
      if (!validation.valid) { updateError(validation.errors.join(' ')); return; }
      if (!teacherExecution) { updateError(teacherConfigurationIssue || 'Configurez votre modèle principal avant de recorriger.'); return; }
    }
    try { saveAssignmentInstruction(profile, value); }
    catch { updateError('Impossible d’enregistrer la consigne sur cet appareil.'); return; }
    if (!regrade) {
      setAssignmentInstructionDraft(undefined);
      setCopyOverviewNotice('Consigne du devoir enregistrée.');
      return;
    }
    const controller = new AbortController();
    batchRegradeCancellation.current = controller;
    isStartingSeriesCorrectionsRef.current = true;
    setIsStartingSeriesCorrections(true);
    setAssignmentInstructionDraft(undefined);
    setCopyOverviewNotice('Préparation des copies à recorriger…');
    setError('');
    try {
      const jobs = await backgroundService.listJobSummaries(profile.id);
      const plan = planBatchRegrading(profile.id, archivedCorrectionsForActiveAssignment, jobs);
      if (plan.busy) throw new Error('Arrêtez les corrections en cours avant de relancer les copies.');
      if (!plan.count) throw new Error('Aucune copie importée à recorriger dans ce devoir.');
      const currentQuestion = buildAssignmentContext({
        title: profile.title, description: profile.description, educationLevel: profile.educationLevel, question: value,
      });
      const scientific = profile.kind === 'scientific-diagram';
      const configuration = scientific ? teacherDiagramSettings : teacherSettings;
      const settings = { ...teacherRunSettings, autoBackgroundCorrection: false };
      const scientificIssue = scientific ? directDiagramAssignmentIssue(profile.rubric, {
        endpoint: configuration.endpoint, analysisModel: configuration.analysisModel ?? '', correctionMethod: configuration.correctionMethod,
      }) : null;
      if (scientificIssue) throw new Error(scientificIssue);
      const rubricFor = (textOnly: boolean) => textOnly
        ? { ...profile.rubric, criteria: partitionScientificRubric(profile.rubric).textCriteria } : profile.rubric;
      await annotationWrite.current;
      const { staged, unavailable } = await stageBatchRegrading({
        plan, assignment: { id: profile.id, question: currentQuestion, rubric: profile.rubric,
          correctionMode: profile.correctionMode, isScientificDiagram: scientific },
        fromNotebook, signal: controller.signal, rubricFor, loadFullQueuedJob,
        loadArchive: async id => archiveService.getCorrection?.(id),
        options: () => ({
          id: `queued-copy-${crypto.randomUUID()}`, now: new Date().toISOString(),
          visionModel: configuration.visionModel ?? '', analysisModel: configuration.analysisModel ?? '',
          thinking: configuration.thinking ?? false, correctionMethod: configuration.correctionMethod,
        }),
        retry: (id, flow, overrides) => backgroundService.retry(id, settings, flow, overrides),
        enqueue: job => backgroundService.enqueue(job, settings),
      });
      if (!staged.length) throw new Error('Consigne enregistrée, mais aucune copie n’a pu être récupérée pour la recorriger.');
      setCopyOverviewFilterTouched(true);
      setCopyOverviewFilter('all');
      setCopyOverviewNotice(`Recorrection lancée pour ${staged.length} copie(s).${unavailable ? ` ${unavailable} copie(s) n’ont pas pu être préparées.` : ''}`);
      await backgroundService.processPending(settings, profile.id, staged, controller.signal);
      controller.signal.throwIfAborted();
    } catch (cause) {
      if (controller.signal.aborted) setCopyOverviewNotice('Recorrection interrompue. Les copies et les notes validées sont conservées.');
      else setError(cause instanceof Error ? cause.message : 'Impossible de relancer les copies.');
    } finally {
      batchRegradeCancellation.current = null;
      isStartingSeriesCorrectionsRef.current = false;
      setIsStartingSeriesCorrections(false);
    }
  }

  async function regradeArchivedCorrection(correction: LocalCorrection) {
    const activeSettings = isScientificDiagramAssignment ? teacherDiagramSettings : teacherSettings;
    const { endpoint, visionModel = '', analysisModel = '', thinking: analysisThinking = false,
      correctionMethod = 'generative' } = activeSettings;
    if (regradingCorrectionId) return;
    setRegradingCorrectionId(correction.id);
    setError('');
    setCopyOverviewNotice('');
    try {
      const profile = assignmentProfiles.find((item) => item.id === activeAssignmentId);
      if (!profile || (correction.assignmentId && correction.assignmentId !== profile.id)) {
        throw new Error('Cette correction ne correspond pas au devoir actuellement sélectionné.');
      }
      const currentValidation = validateRubric(profile.rubric);
      if (!currentValidation.valid) throw new Error(currentValidation.errors.join(' '));
      const scientific = (profile.kind ?? 'standard') === 'scientific-diagram';
      if (scientific) {
        const issue = directDiagramAssignmentIssue(profile.rubric, { endpoint, analysisModel, correctionMethod });
        if (issue) throw new Error(issue);
      }
      const notebookTextOnly = !scientific && (fromNotebook || correction.snapshot?.notebookTextOnly === true);
      const gradingRubric = notebookTextOnly
        ? { ...profile.rubric, criteria: partitionScientificRubric(profile.rubric).textCriteria }
        : profile.rubric;
      if (!gradingRubric.criteria.length) throw new Error('Ce devoir ne contient aucune question écrite à corriger.');
      // A previous attempt is reusable only if it was made with the current
      // assignment. A changed criterion (even with the same id and points)
      // must trigger a new grading pass, not reopen an outdated proposal.
      const jobs = await backgroundService.listJobSummaries(profile.id);
      const existingSummary = jobs.find((job) => job.regradeOfCorrectionId === correction.id && job.status !== 'completed');
      const existing = existingSummary ? await loadFullQueuedJob(existingSummary.id) : null;
      const currentQuestion = buildAssignmentContext({
        title: profile.title, description: profile.description ?? '',
        educationLevel: profile.educationLevel ?? '', question: profile.question,
      });
      if (existing && existing.status !== 'failed' && existing.status !== 'completed') {
        const sameRubric = rubricEvaluationSignature(existing.rubric) === rubricEvaluationSignature(gradingRubric);
        if (!sameRubric || existing.question !== currentQuestion) {
          if (existing.status === 'processing') {
            throw new Error('Cette copie est encore en cours de correction avec l’ancien barème. Arrêtez le traitement avant de la recorriger.');
          }
          await annotationWrite.current;
          await backgroundService.retry(existing.id, {
            ...teacherRunSettings, autoBackgroundCorrection,
          }, scientific ? 'scientific-diagram-direct' : undefined, {
            rubric: gradingRubric, question: currentQuestion,
          });
          restoreCurrentAssignmentSettings();
          await loadNextQueuedCopy(existing.id);
          setCopyOverviewNotice('Correction relancée avec le barème actuel. La correction validée précédente est conservée.');
          return;
        }
        restoreCurrentAssignmentSettings();
        await loadNextQueuedCopy(existing.id);
        setReviewMessage(existing.status === 'ready'
          ? 'Une nouvelle correction est déjà prête à vérifier. La version précédente reste enregistrée.'
          : 'Une recorrrection existe déjà. La correction précédente reste enregistrée.');
        return;
      }
      const archived = correction.imagesDeferred
        ? await archiveService.getCorrection?.(correction.id)
        : correction;
      if (!archived?.snapshot) throw new Error('Impossible de retrouver la copie enregistrée sur cet appareil.');
      const now = new Date().toISOString();
      const job = createRegradingJob(archived, {
        id: profile.id,
        question: currentQuestion,
        rubric: gradingRubric,
        correctionMode: profile.correctionMode,
        isScientificDiagram: scientific,
      }, {
        id: existing?.status === 'failed' ? existing.id : `queued-copy-${crypto.randomUUID()}`,
        now, visionModel, analysisModel, thinking: analysisThinking, correctionMethod,
      });
      if (notebookTextOnly) job.notebookTextOnly = true;
      const settings = {
        ...teacherRunSettings,
        autoBackgroundCorrection,
      };
      // The new attempt is persisted before processing; failure leaves the old
      // validated correction untouched and allows recovery after refresh.
      await backgroundService.enqueue(job, settings);
      restoreCurrentAssignmentSettings();
      setRubric(profile.rubric);
      setQuestion(profile.question);
      setCorrectionMode(profile.correctionMode);
      setAssignmentKind(profile.kind ?? 'standard');
      setHasScientificDiagrams(profile.hasScientificDiagrams ?? false);
      await loadNextQueuedCopy(job.id);
      setCopyOverviewNotice('Nouvelle correction créée avec le barème actuel. La correction précédente est conservée.');
      setReviewMessage('Nouvelle correction lancée avec le barème actuel. La note précédente reste enregistrée jusqu’à votre validation.');
      if (!autoBackgroundCorrection) {
        // Clicking "Recorriger" is an explicit launch even in manual batch mode.
        void backgroundService.processPending({ ...settings, autoBackgroundCorrection: false }, profile.id)
          .catch((cause) => setError(cause instanceof Error ? cause.message : 'La recorrrection a échoué.'));
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossible de relancer cette correction enregistrée.');
    } finally {
      setRegradingCorrectionId(null);
    }
  }

  return {
    openAssignmentInstruction, regradeArchivedCorrection, applyAssignmentInstruction,
    appendQuestionToGradedAssignment,
  };
}
