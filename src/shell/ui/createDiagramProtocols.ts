import { scientificDiagramFactTrialRubric } from '../../evaluation/domain/scientificDiagramFixtures.ts';
import type { RadarBatteryExecution } from '../../evaluation/domain/radarBatteryExecution.ts';
import { awaitOrAbort } from '../../shared/domain/awaitOrAbort.ts';
import type { ModelEvaluationRecord } from '../../evaluation/domain/modelEvaluation.ts';
import type { Rubric } from '../../correction/domain/rubric.ts';
import type { ImageInput } from '../../correction/ports/aiProvider.ts';
import { PILOT_CASES, isLocalPilotProfile, isLoopbackPilotEndpoint, selectPilotProfiles } from '../../evaluation/domain/pilotEvaluationProtocol.ts';
import type { DiagramThinkSetting, EvaluationVisionGateway } from '../../evaluation/ports/evaluationVision.ts';
import type { DiagramProtocolRequest } from '../../evaluation/ui/components/ScientificDiagramProtocolPanel.tsx';
import type { RadarMissingTestRequest } from '../../evaluation/domain/diagramLabRadarLaunch.ts';
import type { DiagramLabReport, DiagramLabArchiveEntry } from '../../evaluation/domain/diagramLabHistory.ts';
import type { DiagramDecisionCheckpoint } from '../../evaluation/domain/diagramLabHistory.ts';
import { radarProfileThinking } from '../../evaluation/domain/radarConfigurations.ts';
import { shouldRetryInvalidDiagramRecord } from '../../evaluation/domain/diagramRunRecovery.ts';
import type { DiagramLabArchiveRepository } from '../../evaluation/ports/diagramLabArchiveRepository.ts';
import { decisionHybridDiagramMethod } from '../../correction/api/index.ts';
import { buildScientificDiagramProtocolReport, diagramMethodIssue, diagramMethodLabels, selectDiagramMethods, respectsDiagramProfileThinking, diagramResumeMethod, usesDirectDiagramVision, type DiagramMethodSelection, type DiagramProtocolCount } from '../../evaluation/domain/scientificDiagramProtocol.ts';
import { SCIENTIFIC_DIAGRAM_FIXTURE_CONTEXT, SCIENTIFIC_DIAGRAM_FIXTURE_RUBRIC, buildScientificDiagramFixtureReport, mergeScientificDiagramFixtureReports, type ScientificDiagramFixtureId, type ScientificDiagramFixtureRun } from '../../evaluation/domain/scientificDiagramFixtures.ts';
import { identifyRadarResumeSlots, radarExecutionFingerprint, resumeFingerprintKey, radarProtocolCases, type RadarResumeSlot } from '../../evaluation/domain/radarCampaignResume.ts';
import { DIAGRAM_SENSITIVITY_CASE_IDS, DIAGRAM_SENSITIVITY_CONTEXT, DIAGRAM_SENSITIVITY_RUBRIC, buildScientificDiagramSensitivityReport, type DiagramSensitivityCaseId, type DiagramSensitivityRun, type DiagramSensitivityPromptMode } from '../../evaluation/domain/scientificDiagramSensitivity.ts';
import {
  buildBlindVisualObservationReport, compareBlindVisualGraph, explainBlindVisualGraph, blindGraphProfileIssue, blindGraphVisionModel, type BlindGraphDiagnostic,
  type BlindVisualObservationRun, type BlindGraphPromptVariant
} from '../../evaluation/domain/scientificDiagramBlindGraph.ts';
import { toBlindGraphObservabilityTrace, type ObservabilityTrace } from '../domain/observability.ts';
import type { LaboratoryProtocol } from './laboratoryProtocol.ts';
import type { RefObject } from 'react';

interface DiagramProtocols extends LaboratoryProtocol {
  diagramArchive: DiagramLabArchiveRepository;
  evaluationVision: EvaluationVisionGateway;
  radarBatteryRef: RefObject<RadarBatteryExecution | null>;
  retainDiagramObservability: (traces: ObservabilityTrace[]) => void;
}

export function createDiagramProtocols({
  busy, aiModelProfiles, selectedEvaluationProfileIds, releasePilotModels, startModelEvaluation,
  evaluationAbortController, evaluationCancelledRef, pilotMemoryErrorRef, reports,
  diagramArchive, evaluationVision, radarBatteryRef, retainDiagramObservability,
}: DiagramProtocols) {
  const {
    pilotBusy, setPilotBusy, pilotStopRef, setDiagramProtocolProgress, setDiagramProtocolReport,
    setDiagramFixtureReport, setDiagramSensitivityReport, setDiagramBlindGraphReport,
    radarTrial, activeDiagramReportRef, diagramArchiveWriter, persistFinishedDiagramReport, blindGraphAbortRef,
  } = reports;

  type DiagramCaseInput = {
    id: 'manual' | ScientificDiagramFixtureId | DiagramSensitivityCaseId;
    images: ImageInput[];
    context?: string;
    promptMode?: DiagramSensitivityPromptMode;
  };

  /** Reuse the same evaluator/provider for the manual case and the three
   * bundled teacher-reference cases. The model never receives the expected
   * score, benchmark decisions or case label. */
  async function executeScientificDiagramCases(
    rubric: Rubric, context: string, cases: readonly DiagramCaseInput[], repetitions: DiagramProtocolCount,
    methodSelection: DiagramMethodSelection,
    onCompleted?: (runs: readonly { caseId: DiagramCaseInput['id']; repetition: number; record: ModelEvaluationRecord; clientDurationMs?: number; promptMode?: DiagramSensitivityPromptMode }[]) => void,
    retryInvalidOnce = false,
    resumeSlots?: readonly RadarResumeSlot[],
    resumeProfileId?: string,
    decisionCheckpoints?: Record<string, DiagramDecisionCheckpoint>,
  ): Promise<Array<{ caseId: DiagramCaseInput['id']; repetition: number; record: ModelEvaluationRecord; clientDurationMs?: number }>> {
    if (busy || pilotBusy) throw new Error('Une évaluation est déjà en cours.');
    const profiles = resumeProfileId
      ? aiModelProfiles.filter(profile => profile.id === resumeProfileId)
      : selectPilotProfiles(aiModelProfiles, selectedEvaluationProfileIds);
    if (resumeProfileId && profiles.length !== 1) throw new Error('Le profil local de cette campagne n’est plus disponible.');
    if (!profiles.length) throw new Error('Sélectionnez une configuration dans l’évaluateur.');
    const issue = profiles.map((profile) => diagramMethodIssue(profile, methodSelection)).find(Boolean);
    if (issue) throw new Error(issue);
    if (profiles.some(isLocalPilotProfile) && !releasePilotModels) {
      throw new Error('Gestionnaire de mémoire Ollama indisponible : impossible de sécuriser les passages successifs.');
    }
    if (!cases.length || cases.some((testCase) => !testCase.images.length)) {
      throw new Error('Chaque schéma doit contenir au moins une image.');
    }
    // The choice of fixture battery must never override the saved reasoning level.
    const respectProfileThinking = respectsDiagramProfileThinking(methodSelection);
    const runs: Array<{ caseId: DiagramCaseInput['id']; repetition: number; record: ModelEvaluationRecord; clientDurationMs?: number; promptMode?: DiagramSensitivityPromptMode }> = [];
    pilotStopRef.current = false;
    evaluationAbortController.current = new AbortController();
    evaluationCancelledRef.current = false;
    pilotMemoryErrorRef.current = null;
    setPilotBusy(true);
    setDiagramProtocolProgress('Préparation de l’évaluation des schémas…');
    try {
      // One profile loaded at a time; reuse it across all cases/repetitions
      // before unloading. Each case is one independent image group.
      for (const profile of profiles) {
        try {
          const methods = selectDiagramMethods(profile, methodSelection);
          // Ask Ollama which Think control this exact model supports. Probe once
          // before any image call (even the OFF control), not once per case.
          let thinkSetting: DiagramThinkSetting = true;
          if (methods.includes('direct-image-generative-thinking')) {
            setDiagramProtocolProgress('Vérification Think · ' + profile.name + '…');
            if (!evaluationVision.detectDiagramThinking) throw new Error('Vérification Think indisponible dans le service Ollama local.');
            thinkSetting = await awaitOrAbort(() => evaluationVision.detectDiagramThinking!(
              profile.configuration.endpoint, profile.configuration.analysisModel,
              methodSelection === 'compare-thinking',
            ), evaluationAbortController.current!.signal);
          }
          for (const method of methods) {
            for (const testCase of cases) {
              for (let repetition = 1; repetition <= repetitions; repetition++) {
                if (pilotStopRef.current || evaluationCancelledRef.current) break;
                if (resumeSlots && !resumeSlots.some(slot => slot.caseId === testCase.id && slot.repetition === repetition && slot.method === diagramResumeMethod(method, methodSelection, profile.configuration.analysisThinking === true))) continue;
                setDiagramProtocolProgress('Schéma ' + testCase.id + ' · ' + profile.name + ' · passage '
                  + repetition + '/' + repetitions + ' · ' + diagramMethodLabels[method]);
                const checkpointKey = JSON.stringify([profile.id, testCase.id, testCase.promptMode ?? null, repetition]);
                const previousCheckpoint = method === decisionHybridDiagramMethod ? decisionCheckpoints?.[checkpointKey] : undefined;
                const inspectionCheckpoint = method === decisionHybridDiagramMethod
                  ? previousCheckpoint?.inspectionCheckpoint ?? { copy: { used: 0, limit: profile.configuration.smartZoomCopyBudget ?? 12 }, leaves: {} }
                  : undefined;
                const rememberDecision = (record: ModelEvaluationRecord) => {
                  if (method !== decisionHybridDiagramMethod || !decisionCheckpoints) return;
                  const result = record.results[0];
                  if (result?.proposal?.scoreIncomplete) {
                    decisionCheckpoints[checkpointKey] = { proposal: result.proposal, decisionHybrid: result.decisionHybrid,
                      analysisMs: result.analysisMs, inspectionCheckpoint,
                      diagnosticRuns: result.diagnosticRuns?.map(({ raw: _raw, requestPrompt: _prompt, requestMetadata: _metadata, error: _error, ...call }) =>
                        ({ ...call, raw: '' })) };
                  } else if (result?.proposal) delete decisionCheckpoints[checkpointKey];
                };
                const evaluationRequest = {
                  pilotCase: PILOT_CASES[0]!, stage: 'integrated' as const, profiles: [profile],
                  caseImages: testCase.images, retainModelAfterRun: true,
                  diagram: {
                    rubric,
                    caseId: testCase.id,
                    repetition,
                    imageCount: testCase.images.length,
                    question: ((testCase.context ?? context) || 'Évalue uniquement les propriétés visibles du schéma scientifique selon le barème fourni.')
                      + ' Vérifie chaque attendu sur le dessin original. N’invente pas de structures absentes ; signale les éléments incertains.',
                    method, previousDecisionRun: previousCheckpoint, inspectionCheckpoint,
                    ...(respectProfileThinking ? { respectProfileThinking: true } : {}),
                    ...(method === 'direct-image-generative-thinking' ? { thinkSetting } : {}),
                  },
                };
                const clientStarted = performance.now();
                const record = await startModelEvaluation(evaluationRequest);
                if (record) {
                  rememberDecision(record);
                  // Persist the first answer immediately, even when invalid.
                  // A browser closing during its targeted retry must not discard it.
                  runs.push({ caseId: testCase.id, repetition, record,
                    clientDurationMs: Math.max(0, Math.round(performance.now() - clientStarted)),
                    ...(testCase.promptMode ? { promptMode: testCase.promptMode } : {}) });
                  onCompleted?.([...runs]);
                  const previousDecisionRun = method === decisionHybridDiagramMethod && record.results[0]?.proposal?.scoreIncomplete
                    ? record.results[0] : undefined;
                  if ((previousDecisionRun || retryInvalidOnce && shouldRetryInvalidDiagramRecord(record))
                    && !pilotStopRef.current && !evaluationCancelledRef.current) {
                    setDiagramProtocolProgress('Schéma ' + testCase.id + ' · ' + profile.name +
                      ' · reprise ciblée du passage ' + repetition + '/' + repetitions + ' après sortie invalide');
                    // A single extra attempt, never a restart of the entire battery.
                    // The initial error remains in observability and the local
                    // checkpoint until a replacement result is available.
                    const retried = await startModelEvaluation(previousDecisionRun
                      ? { ...evaluationRequest, diagram: { ...evaluationRequest.diagram, previousDecisionRun } }
                      : evaluationRequest);
                    if (retried && (!previousDecisionRun || retried.results[0]?.proposal) && !pilotStopRef.current && !evaluationCancelledRef.current) {
                      rememberDecision(retried);
                      runs[runs.length - 1] = { caseId: testCase.id, repetition, record: retried,
                        clientDurationMs: Math.max(0, Math.round(performance.now() - clientStarted)),
                        ...(testCase.promptMode ? { promptMode: testCase.promptMode } : {}) };
                      onCompleted?.([...runs]);
                    }
                  }
                }
                if (pilotStopRef.current || evaluationCancelledRef.current) break;
              }
              if (pilotStopRef.current || evaluationCancelledRef.current) break;
            }
            if (pilotStopRef.current || evaluationCancelledRef.current) break;
          }
        } finally {
          if (isLocalPilotProfile(profile) && releasePilotModels) {
            setDiagramProtocolProgress('Libération de la mémoire après « ' + profile.name + ' »…');
            try {
              await releasePilotModels({
                id: profile.id, name: profile.name, endpoint: profile.configuration.endpoint,
                apiCompatible: false, visionModel: profile.configuration.visionModel,
                analysisModel: profile.configuration.analysisModel,
                thinking: profile.configuration.analysisThinking,
                correctionMethod: profile.configuration.correctionMethod,
                directVisualDecision: usesDirectDiagramVision(profile),
              }, 'integrated');
            } catch (cause) {
              pilotMemoryErrorRef.current = 'Impossible de libérer « ' + profile.name + ' » : ' +
                (cause instanceof Error ? cause.message : String(cause));
              pilotStopRef.current = true;
              evaluationCancelledRef.current = true;
            }
          }
        }
        if (pilotStopRef.current || evaluationCancelledRef.current) break;
      }
      setDiagramProtocolProgress(pilotMemoryErrorRef.current ??
        (pilotStopRef.current || evaluationCancelledRef.current
          ? 'Essai arrêté. Les passages terminés restent exportables.'
          : 'Série terminée.'));
    } finally {
      setPilotBusy(false);
    }
    return runs;
  }

  async function runScientificDiagramProtocol(request: DiagramProtocolRequest) {
    const createdAt = new Date().toISOString();
    activeDiagramReportRef.current = 'personal';
    setDiagramProtocolReport(null);
    const build = (runs: readonly { repetition: number; record: ModelEvaluationRecord; clientDurationMs?: number }[]) =>
      buildScientificDiagramProtocolReport(
        runs.map(({ repetition, record, clientDurationMs }) => ({ repetition, record, clientDurationMs })),
        request.rubric, request.gold, request.repetitions, createdAt, request.images.length,
      );
    const runs = await executeScientificDiagramCases(
      request.rubric, request.context, [{ id: 'manual', images: request.images }], request.repetitions,
      request.methodSelection, (completed) => setDiagramProtocolReport(build(completed)),
    );
    const report = build(runs);
    setDiagramProtocolReport(report);
    await persistFinishedDiagramReport(report);
    return report;
  }

  async function runScientificDiagramFixtures(
    request: { cases: Array<{ id: ScientificDiagramFixtureId; images: ImageInput[] }>; repetitions: DiagramProtocolCount; methodSelection: DiagramMethodSelection; resume?: RadarMissingTestRequest['steps'][number]['resume'] },
  ) {
    let createdAt = new Date().toISOString();
    let sourceEntry: DiagramLabArchiveEntry | undefined;
    let previousReport: (ReturnType<typeof buildScientificDiagramFixtureReport> & Pick<DiagramLabReport, 'resumeFingerprints' | 'resumeScope' | 'resumedFrom' | 'resumeHistory'>) | undefined;
    const profile = request.resume ? aiModelProfiles.find(item => item.id === request.resume?.profileId) : undefined;
    const protocol: 'reference' | 'arrows' | 'classroom' = request.cases.every(item => ['A', 'B', 'C'].includes(item.id)) ? 'reference'
      : request.cases.every(item => ['D', 'E'].includes(item.id)) ? 'arrows' : 'classroom';
    const caseIds = request.cases.map(item => item.id).sort();
    const canonicalCaseIds = radarProtocolCases[protocol].filter(id => ['A', 'B', 'C', 'D', 'E', 'R1', 'R2', 'R3'].includes(id)).sort();
    const resumableScope = !radarTrial.current?.comparisonId && JSON.stringify(caseIds) === JSON.stringify(canonicalCaseIds);
    if (request.resume) {
      sourceEntry = (await diagramArchive.list()).find(entry => entry.id === request.resume!.reportId);
      if (!sourceEntry || sourceEntry.report.format !== 'companion-scientific-diagram-fixture-report' || !profile) {
        throw new Error('La campagne à reprendre ou sa configuration locale n’est plus disponible.');
      }
      previousReport = sourceEntry.report as NonNullable<typeof previousReport>;
      const scope = previousReport.resumeScope;
      if (!scope || scope.protocol !== protocol || scope.methodSelection !== request.methodSelection ||
        scope.plannedRepetitions !== previousReport.plannedRepetitions ||
        JSON.stringify([...scope.caseIds].sort()) !== JSON.stringify([...radarProtocolCases[scope.protocol]].filter(id => ['A','B','C','D','E','R1','R2','R3'].includes(id)).sort()) ||
        request.repetitions !== previousReport.plannedRepetitions) {
        throw new Error('La campagne ne contient pas les métadonnées nécessaires pour vérifier la reprise.');
      }
      const expected = identifyRadarResumeSlots(previousReport, profile.id, '', protocol);
      const requestedKey = (slots: readonly RadarResumeSlot[]) => JSON.stringify(slots.map(({caseId,repetition,method}) => [caseId,repetition,method]).sort());
      if (requestedKey(expected) !== requestedKey(request.resume.slots)) {
        throw new Error('Les passages manquants ont changé depuis l’ouverture de la campagne. Actualisez son historique.');
      }
      if (caseIds.some(id => !request.resume!.slots.some(slot => slot.caseId === id))) {
        throw new Error('La reprise contient un dessin sans passage manquant.');
      }
      const fingerprint = await radarExecutionFingerprint({ configuration: profile.configuration, protocol,
        method: scope.methodSelection, plannedRepetitions: previousReport.plannedRepetitions,
        caseIds: scope.caseIds, rubric: previousReport.rubric, protocolId: previousReport.protocolId });
      if (!fingerprint || previousReport.resumeFingerprints?.[resumeFingerprintKey(profile.id, scope.methodSelection)] !== fingerprint) {
        throw new Error('La configuration, le barème, la méthode ou le protocole a changé. Démarrez une nouvelle campagne pour éviter de mélanger les résultats.');
      }
      createdAt = previousReport.createdAt;
    }
    diagramArchiveWriter.register(createdAt, radarTrial.current);
    activeDiagramReportRef.current = 'fixture';
    setDiagramFixtureReport(null);
    const profiles = selectPilotProfiles(aiModelProfiles, selectedEvaluationProfileIds);
    const resumeFingerprints: Record<string, string> = {};
    if (!request.resume && resumableScope) for (const selected of profiles) {
      const fingerprint = await radarExecutionFingerprint({ configuration: selected.configuration, protocol,
        method: request.methodSelection, plannedRepetitions: request.repetitions, caseIds,
        rubric: SCIENTIFIC_DIAGRAM_FIXTURE_RUBRIC,
        protocolId: 'scientific-diagram-generated-a-b-c-plus-label-pointers-classroom-raster-v9' });
      if (fingerprint) resumeFingerprints[resumeFingerprintKey(selected.id, request.methodSelection)] = fingerprint;
    }
    const decisionCheckpoints: Record<string, DiagramDecisionCheckpoint> = structuredClone(sourceEntry?.decisionCheckpoints ?? {});
    const build = (runs: readonly { caseId: DiagramCaseInput['id']; repetition: number; record: ModelEvaluationRecord; clientDurationMs?: number }[]) => {
      const fresh = buildScientificDiagramFixtureReport(
        runs.filter((run): run is ScientificDiagramFixtureRun => run.caseId !== 'manual'),
        request.repetitions, createdAt,
      );
      const report = previousReport && request.resume ? mergeScientificDiagramFixtureReports(previousReport, fresh,
        request.resume.slots, request.resume.reportId) : { ...fresh, resumeFingerprints,
        ...(resumableScope ? { resumeScope: { protocol, methodSelection: request.methodSelection,
          caseIds, plannedRepetitions: request.repetitions } } : {}) };
      diagramArchiveWriter.attachDecisionCheckpoints(report, decisionCheckpoints);
      return report;
    };
    const runs = await executeScientificDiagramCases(
      radarTrial.current?.diagramFacts ? scientificDiagramFactTrialRubric() : SCIENTIFIC_DIAGRAM_FIXTURE_RUBRIC,
      SCIENTIFIC_DIAGRAM_FIXTURE_CONTEXT, request.cases, request.repetitions, request.methodSelection,
      (completed) => setDiagramFixtureReport(build(completed)), true,
      request.resume?.slots,
      request.resume?.profileId, decisionCheckpoints,
    );
    const report = build(runs);
    setDiagramFixtureReport(report);
    await persistFinishedDiagramReport(report);
    return report;
  }

  async function runScientificDiagramSensitivity(
    request: {
      cases: Array<{ id: DiagramSensitivityCaseId; images: ImageInput[]; promptMode: DiagramSensitivityPromptMode; context: string }>;
      promptModes: DiagramSensitivityPromptMode[];
      repetitions: DiagramProtocolCount;
      methodSelection: DiagramMethodSelection;
    },
  ) {
    const createdAt = new Date().toISOString();
    diagramArchiveWriter.register(createdAt, radarTrial.current);
    activeDiagramReportRef.current = 'sensitivity';
    setDiagramSensitivityReport(null);
    const build = (runs: readonly { caseId: DiagramCaseInput['id']; repetition: number; record: ModelEvaluationRecord; clientDurationMs?: number; promptMode?: DiagramSensitivityPromptMode }[]) =>
      buildScientificDiagramSensitivityReport(
        runs.filter((run) => DIAGRAM_SENSITIVITY_CASE_IDS.some((id) => id === run.caseId))
          .map((run): DiagramSensitivityRun => ({ caseId: run.caseId as DiagramSensitivityCaseId,
            repetition: run.repetition, record: run.record, clientDurationMs: run.clientDurationMs, promptMode: run.promptMode })),
        request.repetitions, createdAt, request.promptModes,
      );
    const runs = await executeScientificDiagramCases(
      DIAGRAM_SENSITIVITY_RUBRIC, DIAGRAM_SENSITIVITY_CONTEXT,
      request.cases, request.repetitions, request.methodSelection,
      (completed) => setDiagramSensitivityReport(build(completed)), true,
    );
    const report = build(runs);
    setDiagramSensitivityReport(report);
    await persistFinishedDiagramReport(report);
    return report;
  }

  async function runScientificDiagramBlindGraph(
    request: { cases: Array<{ id: DiagramSensitivityCaseId; images: ImageInput[] }>; repetitions: DiagramProtocolCount; zoomUncertainArrows?: boolean; promptVariant?: BlindGraphPromptVariant },
  ) {
    if (busy || pilotBusy) throw new Error('Une évaluation est déjà en cours.');
    if (!evaluationVision.extractBlindDiagramGraph) throw new Error('Lecteur de graphe indisponible.');
    const profiles = selectPilotProfiles(aiModelProfiles, selectedEvaluationProfileIds);
    if (!profiles.length) throw new Error('Sélectionnez une configuration Vision.');
    const graphIssue = profiles.map(blindGraphProfileIssue).find((issue): issue is string => Boolean(issue));
    if (graphIssue) throw new Error(graphIssue);
    const choices = profiles.map((profile) => ({
      profile, model: blindGraphVisionModel(profile),
    }));
    if (choices.some(({ model }) => !model)) {
      throw new Error('Modèle Vision manquant pour une configuration sélectionnée.');
    }
    if (request.cases.length !== DIAGRAM_SENSITIVITY_CASE_IDS.length ||
      request.cases.some((item) => !item.images.length)) {
      throw new Error('Les six dessins doivent avoir une image préparée.');
    }
    activeDiagramReportRef.current = 'graph';
    setDiagramBlindGraphReport(null);
    const createdAt = new Date().toISOString();
    diagramArchiveWriter.register(createdAt, radarTrial.current);
    const runs: BlindVisualObservationRun[] = [];
    let tracedRuns = 0;
    const emit = () => {
      if (runs.length > tracedRuns) {
        retainDiagramObservability(runs.slice(tracedRuns).map((run) =>
          toBlindGraphObservabilityTrace(run, new Date().toISOString())));
        tracedRuns = runs.length;
      }
      const report = buildBlindVisualObservationReport(runs, request.repetitions, createdAt, request.promptVariant ?? 'baseline');
      setDiagramBlindGraphReport(report);
      return report;
    };
    const controller = new AbortController();
    blindGraphAbortRef.current = controller;
    pilotStopRef.current = false;
    evaluationAbortController.current = new AbortController();
    setPilotBusy(true);
    try {
      for (const { profile, model } of choices) {
        for (const entry of request.cases) {
          for (let repetition = 1; repetition <= request.repetitions; repetition++) {
            if (controller.signal.aborted || pilotStopRef.current) break;
            setDiagramProtocolProgress('Observation indépendante ' + entry.id +
              ' · ' + profile.name + ' · ' + repetition + '/' + request.repetitions);
            const started = performance.now();
            let diagnostic: BlindGraphDiagnostic | undefined;
            try {
              const graph = await evaluationVision.extractBlindDiagramGraph(
                profile.configuration.endpoint, model, entry.images[0]!, controller.signal,
                (value) => { diagnostic = value; },
                { apiCompatible: profile.configuration.apiCompatible, apiKey: profile.configuration.apiKey,
                  omitReasoningParameter: profile.configuration.omitReasoningParameter,
                  promptVariant: request.promptVariant ?? 'baseline',
                  think: radarBatteryRef.current ? radarProfileThinking(profile.configuration) : false },
                request.zoomUncertainArrows,
              );
              runs.push({
                caseId: entry.id, repetition, profileId: profile.id, profileName: profile.name,
                model, zoom: Boolean(request.zoomUncertainArrows), promptVariant: request.promptVariant ?? 'baseline', provider: profile.configuration.apiCompatible ? 'openai-compatible' : 'ollama-local',
                remote: !isLoopbackPilotEndpoint(profile.configuration.endpoint),
                status: 'success', durationMs: Math.round(performance.now() - started),
                clientDurationMs: Math.max(0, Math.round(performance.now() - started)),
                providerDurationMs: diagnostic?.providerDurationMs ?? null,
                observations: compareBlindVisualGraph(graph), graph, diagnostic,
                relationDetails: explainBlindVisualGraph(graph),
                arrowCount: graph.arrows.length, containmentCount: graph.containment.length,
              });
            } catch (cause) {
              const interrupted = controller.signal.aborted ||
                (cause instanceof Error && cause.name === 'AbortError');
              runs.push({
                caseId: entry.id, repetition, profileId: profile.id, profileName: profile.name,
                model, zoom: Boolean(request.zoomUncertainArrows), promptVariant: request.promptVariant ?? 'baseline', provider: profile.configuration.apiCompatible ? 'openai-compatible' : 'ollama-local',
                remote: !isLoopbackPilotEndpoint(profile.configuration.endpoint),
                status: interrupted ? 'aborted' : 'failed',
                durationMs: Math.round(performance.now() - started),
                observations: {}, arrowCount: 0, containmentCount: 0, diagnostic,
                errorCategory: interrupted ? 'cancelled'
                  : cause instanceof Error && /JSON|graphe|visuel|Sortie|observation/i.test(cause.message)
                    ? 'invalid-output' : 'network',
              });
              if (interrupted) { emit(); break; }
            }
            emit();
          }
          if (controller.signal.aborted || pilotStopRef.current) break;
        }
        if (controller.signal.aborted || pilotStopRef.current) break;
      }
      const report = emit();
      await persistFinishedDiagramReport(report);
      return report;
    } finally {
      if (blindGraphAbortRef.current === controller) blindGraphAbortRef.current = null;
      setDiagramProtocolProgress(controller.signal.aborted ? 'Observation interrompue.' : 'Observation terminée.');
      setPilotBusy(false);
    }
  }

  return {
    runScientificDiagramProtocol, runScientificDiagramFixtures,
    runScientificDiagramSensitivity, runScientificDiagramBlindGraph,
  };
}
