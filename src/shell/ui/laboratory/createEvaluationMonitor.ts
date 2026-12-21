import { pushAppNotification, type AppNotification } from '../../../shared/domain/appNotifications.ts';
import { resolveEvaluationActivityOutcome } from '../../../evaluation/domain/evaluationActivityStatus.ts';
import type { EvaluationActivity } from '../workspaceTypes.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function createEvaluationMonitor({ evaluationWorkspace, workspaceRoute, teacherWorkspace }: Pick<WorkspaceBindings, 'evaluationWorkspace' | 'workspaceRoute' | 'teacherWorkspace'>) {
  const {
    evaluationCancelledRef, evaluationAbortController, setEvaluationProgress, setEvaluationActivity,
    setPilotMessage, setDiagramProtocolProgress, pilotStopRef, biologyCampaign, radarBatteryRef,
    setEvaluationJourney, setEvaluationWorkspaceStep, setBiologyRadarOpen, setEvaluationBiologyScenario,
    pilotMemoryErrorRef, pilotMessageRef, setReportId, setEvaluationJumpTarget, setDiagramLabView,
    showCampaigns, evaluationActivity,
  } = evaluationWorkspace;
  const { setError, visibility, setInterfaceMode } = workspaceRoute;
  const { setShowAiSettings, setShowAssignmentsHome, setTeacherStep } = teacherWorkspace;

  function cancelModelEvaluation() {
    // Abort the active Ollama/OpenAI request, not only the next evaluation step.
    evaluationCancelledRef.current = true;
    evaluationAbortController.current?.abort();
    setEvaluationProgress((current) => current?.status === 'running'
      ? { ...current, status: 'cancelled', currentConfiguration: null, currentStage: null } : current);
    setEvaluationActivity((current) => current?.status === 'running'
      ? { ...current, status: 'cancelled', error: 'Arrêt immédiat demandé. Requête IA annulée.' } : current);
    setPilotMessage('Interruption demandée. Les résultats déjà terminés restent disponibles.');
    setDiagramProtocolProgress('Interruption demandée. Les résultats terminés sont conservés.');
    setError('');
  }

  async function followEvaluation<T>(activity: Omit<EvaluationActivity, 'status'>, execute: () => Promise<T>): Promise<T> {
    pilotStopRef.current = false;
    evaluationAbortController.current = new AbortController();
    evaluationCancelledRef.current = false;
    const campaignId = activity.journey === 'biology' ? (crypto.randomUUID?.() ?? 'biology-' + Date.now()) : undefined;
    if (campaignId) biologyCampaign.current = campaignId;
    setEvaluationActivity({ ...activity, status: 'running',
      ...(activity.journey === 'diagrams' && radarBatteryRef.current
        ? { radarBattery: radarBatteryRef.current } : {}),
    });
    // A launch from the radar must show the matching test, not the previous personal-copy form.
    if (activity.journey === 'biology') {
      setEvaluationJourney('biology');
      setEvaluationWorkspaceStep('configuration');
      setBiologyRadarOpen(false);
      setEvaluationBiologyScenario(activity.scenario ?? 'contracts');
    }
    if (activity.journey === 'diagrams') setDiagramProtocolProgress('Préparation des schémas et des modèles…');
    if (activity.journey === 'biology') setPilotMessage('Préparation du protocole…');
    try {
      const outcome = await execute();
      const result = resolveEvaluationActivityOutcome({
        journey: activity.journey, interrupted: evaluationCancelledRef.current || pilotStopRef.current,
        pilotMemoryError: pilotMemoryErrorRef.current, pilotMessage: pilotMessageRef.current, outcome,
      });
      const campaignResult = campaignId ?? (outcome && typeof outcome === 'object' &&
        'format' in outcome && 'createdAt' in outcome ? String(outcome.format) + ':' + outcome.createdAt :
        outcome && typeof outcome === 'object' && 'id' in outcome ? String(outcome.id) : undefined);
      setEvaluationActivity((current) => current?.title === activity.title
        ? { ...current, ...result, campaignId: campaignResult } : current);
      pushAppNotification({
        title: result.status === 'completed' ? 'Test terminé' : result.status === 'partial' ? 'Résultats partiels' : result.status === 'cancelled' ? 'Test interrompu' : 'Test en échec',
        message: activity.title + ' · ' + activity.profiles + (result.error ? ' · ' + result.error.slice(0, 180) : ''),
        kind: result.status === 'completed' ? 'success' : result.status === 'cancelled' || result.status === 'partial' ? 'warning' : 'error',
        target: 'evaluation', journey: activity.journey, targetId: activity.targetId, campaignId: campaignResult,
      });
      return outcome;
    } catch (cause) {
      const error = cause instanceof Error ? cause.message : String(cause);
      setEvaluationActivity((current) => current?.title === activity.title
        ? { ...current, status: 'failed', error } : current);
      pushAppNotification({
        title: 'Test en échec', message: activity.title + ' · ' + error.slice(0, 180),
        kind: 'error', target: 'evaluation', journey: activity.journey, targetId: activity.targetId,
      });
      throw cause;
    }
  }

  function openNotification(item: AppNotification) {
    if (item.target === 'evaluation' && visibility.laboratory) {
      setShowAiSettings(false);
      setShowAssignmentsHome(false);
      setInterfaceMode('diagnostic');
      if (item.campaignId && item.journey === 'diagrams') {
        setReportId(item.campaignId);
        setEvaluationJourney('diagrams');
        setBiologyRadarOpen(false);
        setEvaluationJumpTarget(null);
        setDiagramLabView('history');
        setEvaluationWorkspaceStep('configuration');
        return;
      }
      if (item.campaignId) { showCampaigns({ domain: item.journey, ids: [item.campaignId] }); return; }
      setBiologyRadarOpen(false);
      setEvaluationJourney(item.journey ?? 'custom');
      if (item.journey === 'diagrams') setDiagramLabView('protocols');
      setEvaluationWorkspaceStep(item.journey === 'custom' ? 'results' : 'configuration');
      if (item.targetId) setEvaluationJumpTarget(item.targetId);
    } else if (item.target === 'correction') {
      setShowAiSettings(false);
      setInterfaceMode('teacher');
      setShowAssignmentsHome(false);
      setTeacherStep('overview');
    } else if (item.target === 'diagnostic' && visibility.observability) {
      setShowAiSettings(false);
      setInterfaceMode('observability');
    }
  }

  function showEvaluationActivity() {
    if (!evaluationActivity) return;
    if (evaluationActivity.campaignId && evaluationActivity.status !== 'running' && evaluationActivity.journey === 'biology') { showCampaigns({ domain: 'biology', ids: [evaluationActivity.campaignId] }); return; }
    // A finished scientific test has a persisted, deterministic campaign ID.
    // Open its evidence directly instead of sending the teacher back to the
    // crowded protocol launcher (which may show a different active battery).
    if (evaluationActivity.campaignId && evaluationActivity.status !== 'running' && evaluationActivity.journey === 'diagrams') {
      setReportId(evaluationActivity.campaignId);
      setEvaluationJourney('diagrams');
      setBiologyRadarOpen(false);
      setEvaluationJumpTarget(null);
      setDiagramLabView('history');
      setEvaluationWorkspaceStep('configuration');
      return;
    }
    setBiologyRadarOpen(false);
    setEvaluationJourney(evaluationActivity.journey);
    // Keep the live stage selected by the active runner; the initial scenario can differ from it.
    if (evaluationActivity.journey === 'biology' && evaluationActivity.status !== 'running' && evaluationActivity.scenario) {
      setEvaluationBiologyScenario(evaluationActivity.scenario);
    }
    if (evaluationActivity.journey === 'diagrams') setDiagramLabView('protocols');
    setEvaluationWorkspaceStep(evaluationActivity.journey === 'custom'
      ? evaluationActivity.status === 'running' ? 'execution' : 'results'
      : 'configuration');
    setEvaluationJumpTarget(evaluationActivity.journey === 'custom' && evaluationActivity.status === 'running'
      ? 'evaluation-results' : evaluationActivity.targetId);
  }

  return {
    cancelModelEvaluation, followEvaluation, openNotification, showEvaluationActivity,
  };
}
