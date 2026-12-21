import { useBiologyProtocols } from '../useBiologyProtocols.ts';
import { createDiagramProtocols } from '../createDiagramProtocols.ts';
import { scienceMethods } from '../../../evaluation/domain/radarTimeline.ts';
import type { BiologyMethod } from '../../../evaluation/domain/radarRemainingMethods.ts';
import { describeRadarBattery } from '../../../evaluation/domain/radarBatteryExecution.ts';
import { pushAppNotification } from '../../../shared/domain/appNotifications.ts';
import type { RadarMissingTestRequest } from '../../../evaluation/domain/diagramLabRadarLaunch.ts';
import { QUESTION_CONTRACT_CASES, type QuestionContractVariant } from '../../../evaluation/domain/questionContractPilot.ts';
import { questionContractRepeatabilitySteps } from '../../../evaluation/domain/questionContractRepeatability.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function useLaboratoryCampaigns({
  correctionProgress, modelSettings, evaluationWorkspace, services, modelEvaluation, workspaceRoute,
  diagnosticHistory, evaluationMonitor,
}: Pick<WorkspaceBindings,
  'correctionProgress' | 'modelSettings' | 'evaluationWorkspace' | 'services' | 'modelEvaluation' |
  'workspaceRoute' | 'diagnosticHistory' | 'evaluationMonitor'
>) {
  const { busy } = correctionProgress;
  const { aiModelProfiles } = modelSettings;
  const {
    selectedEvaluationProfileIds, evaluationAbortController, evaluationCancelledRef, pilotMemoryErrorRef,
    reports, setEvaluationStageMode, setEvaluationVisualDirect, setEvaluationBiologyScenario, radarBatteryRef,
    methodBatchStopped, scienceMethodQueue, setMethodBatchProgress, blindGraphAbortRef, pilotStopRef,
    pilotBusy, radarAutoBusy, setRadarBattery, setEvaluationActivity, setSelectedEvaluationProfileIds,
    setRadarAutoRequest, radarAutoSequence, setEvaluationJourney, setEvaluationWorkspaceStep,
    setDiagramLabView, biologyMethodBatchRunning, setMethodBatchReturnLab,
  } = evaluationWorkspace;
  const { releasePilotModels, service, evaluationVision } = services;
  const { startModelEvaluation } = modelEvaluation;
  const { setError, diagramArchive } = workspaceRoute;
  const { retainDiagramObservability } = diagnosticHistory;
  const { cancelModelEvaluation, followEvaluation } = evaluationMonitor;

  const laboratoryProtocol = {
    busy, aiModelProfiles, selectedEvaluationProfileIds, releasePilotModels, startModelEvaluation,
    evaluationAbortController, evaluationCancelledRef, pilotMemoryErrorRef, reports,
  };
  const {
    pilotEnabled, pilotRuns, pilotContractRuns, pilotRepeatabilityRuns, pilotRepeatabilityPlanned,
    pilotRepeatabilitySuite, pilotRepeatabilityProgress, pilotConcurrencyRuns, biologyRadarHistory,
    preparePilotProtocol, uploadPilotImages, runPilotProtocol, runPilotQuestionContractBenchmark,
    runPilotRepeatabilityBenchmark, runPilotConcurrencyBenchmark, exportPilotReport, copyPilotReport,
  } = useBiologyProtocols({
    ...laboratoryProtocol, service, setEvaluationStageMode, setEvaluationVisualDirect,
    setEvaluationBiologyScenario, setError,
  });
  const {
    runScientificDiagramProtocol, runScientificDiagramFixtures,
    runScientificDiagramSensitivity, runScientificDiagramBlindGraph,
  } = createDiagramProtocols({
    ...laboratoryProtocol, diagramArchive, evaluationVision, radarBatteryRef, retainDiagramObservability,
  });

  function stopPilotProtocol() {
    methodBatchStopped.current = true;
    scienceMethodQueue.current = null;
    setMethodBatchProgress(null);
    blindGraphAbortRef.current?.abort();
    pilotStopRef.current = true;
    cancelModelEvaluation();
  }

  function runRadarPlan(planned: Omit<RadarMissingTestRequest, 'id'>) {
    if (busy || pilotBusy || radarAutoBusy || !aiModelProfiles.some((profile) => profile.id === planned.profileId)) return;
    const firstBattery = planned.steps.length ? describeRadarBattery(planned, 0) : null;
    radarBatteryRef.current = firstBattery;
    setRadarBattery(firstBattery);
    setEvaluationActivity(null);
    setSelectedEvaluationProfileIds([planned.profileId]);
    setRadarAutoRequest({ ...planned, id: ++radarAutoSequence.current });
    setEvaluationJourney('diagrams');
    setEvaluationWorkspaceStep('configuration');
    setDiagramLabView('protocols');
  }

  function runRemainingScientificMethods(requests: Array<Omit<RadarMissingTestRequest, 'id'>>) {
    if (!requests.length || busy || pilotBusy || radarAutoBusy || scienceMethodQueue.current || biologyMethodBatchRunning.current) return;
    if (requests.some(request => !aiModelProfiles.some(profile => profile.id === request.profileId))) return;
    const [first, ...remaining] = requests;
    methodBatchStopped.current = false;
    setMethodBatchReturnLab(null);
    scienceMethodQueue.current = { remaining, total: requests.length, failures: 0 };
    setMethodBatchProgress({domain: 'diagrams', current: 1, total: requests.length,
      label: first!.trial ? scienceMethods[first!.trial.method].label : first!.profileName});
    runRadarPlan(first!);
  }

  function runRemainingBiologyMethods(profileId: string, methods: BiologyMethod[]) {
    const profile = aiModelProfiles.find(item => item.id === profileId);
    if (!profile || !methods.length || busy || pilotBusy || radarAutoBusy || scienceMethodQueue.current || biologyMethodBatchRunning.current) return;
    biologyMethodBatchRunning.current = true;
    methodBatchStopped.current = false;
    setMethodBatchReturnLab(null);
    void (async () => {
      let failures = 0;
      for (const [index, method] of methods.entries()) {
        if (methodBatchStopped.current) break;
        setMethodBatchProgress({domain: 'biology', current: index + 1, total: methods.length,
          label: method === 'contract' ? 'Contrats par question' : 'Barème standard'});
        try {
          await followEvaluation({
            title: 'Biologie · évaluation de la méthode ' + method,
            journey: 'biology', scenario: 'contracts',
            targetId: 'evaluation-biology-contract-launch', profiles: profile.name,
          }, async () => {
            const comparison = await runPilotQuestionContractBenchmark([profile], method);
            if (pilotStopRef.current || evaluationCancelledRef.current) return 0;
            const stress = await runPilotRepeatabilityBenchmark(3, 'stress', [profile], method);
            return { usable: (comparison?.usable ?? 0) + (stress?.usable ?? 0),
              planned: QUESTION_CONTRACT_CASES.length + questionContractRepeatabilitySteps(3, 'stress').length };
          });
          if (pilotStopRef.current || evaluationCancelledRef.current) break;
        } catch { failures++; }
      }
      biologyMethodBatchRunning.current = false;
      setMethodBatchProgress(null);
      if (!methodBatchStopped.current && !pilotStopRef.current && !evaluationCancelledRef.current) {
        setMethodBatchReturnLab('biology');
        setEvaluationWorkspaceStep('dashboard');
        if (failures) pushAppNotification({title: 'Méthodes biologiques incomplètes',
          message: failures + ' méthode(s) ont rencontré une erreur. Consultez les campagnes.',
          kind: 'warning', target: 'evaluation', journey: 'biology'});
      }
    })();
  }

  function evaluateBiologyModel(profileId: string, baseline = true, traps = true, variant?: QuestionContractVariant) {
    const profile = aiModelProfiles.find((item) => item.id === profileId);
    if (!profile || busy || pilotBusy) return;
    setSelectedEvaluationProfileIds([profileId]);
    void followEvaluation({
      title: 'Biologie · évaluation complète du modèle',
      journey: 'biology', scenario: baseline ? 'contracts' : 'repeatability',
      targetId: baseline ? 'evaluation-biology-contract-launch' : 'evaluation-biology-repeatability-launch',
      profiles: profile.name,
    }, async () => {
      const comparison = baseline ? await runPilotQuestionContractBenchmark([profile], variant) : undefined;
      if (pilotStopRef.current || evaluationCancelledRef.current) return 0;
      // Run the stress battery even when A/B/C was only partially resolved.
      // This keeps independently measurable axes available in the radar.
      const stress = traps ? await runPilotRepeatabilityBenchmark(3, 'stress', [profile], variant) : undefined;
      return {
        usable: (comparison?.usable ?? 0) + (stress?.usable ?? 0),
        planned: (baseline ? QUESTION_CONTRACT_CASES.length * (variant ? 1 : 2) : 0) +
          (traps ? questionContractRepeatabilitySteps(3, 'stress').length : 0),
      };
    });
  }

  return {
    stopPilotProtocol, biologyRadarHistory, runScientificDiagramProtocol, runScientificDiagramFixtures,
    runScientificDiagramSensitivity, runScientificDiagramBlindGraph, pilotEnabled, pilotRuns,
    pilotContractRuns, pilotRepeatabilityRuns, pilotRepeatabilityPlanned, pilotRepeatabilitySuite,
    pilotRepeatabilityProgress, pilotConcurrencyRuns, preparePilotProtocol, uploadPilotImages,
    runPilotProtocol, runPilotConcurrencyBenchmark, runPilotQuestionContractBenchmark,
    runPilotRepeatabilityBenchmark, exportPilotReport, copyPilotReport, runRadarPlan, evaluateBiologyModel,
    runRemainingScientificMethods, runRemainingBiologyMethods,
  };
}
