import type { PilotRunOptions } from '../laboratoryProtocol.ts';
import { supportsSharedResponsesContext } from '../../../shared/domain/sharedResponsesContext.ts';
import { diagramExecutionPlan } from '../../../evaluation/application/diagramExecutionPlan.ts';
import { isInspectionStrategy } from '../../../evaluation/domain/inspectionStrategies.ts';
import { canTryVisualDecision } from '../../../shared/domain/decisionModelCapabilities.ts';
import { aiTransport, endpointForTransport } from '../../../shared/domain/lmStudioTransport.ts';
import { extractDiagramGraphEvidence, extractDiagramGraphEvidenceV2, graphGradingContext } from '../../../evaluation/application/diagramGraphEvidence.ts';
import { awaitOrAbort } from '../../../shared/domain/awaitOrAbort.ts';
import type { GradingProposal } from '../../../correction/domain/grading.ts';
import {
  calculateReportedTokensPerSecondForStage, canCompareModelEvaluationRecords, runModelEvaluation,
  sumReportedTokensForStage, sumReportedProviderDurationForStage, type ModelEvaluationRecord,
  type ModelEvaluationConfiguration,
} from '../../../evaluation/domain/modelEvaluation.ts';
import { validateRubric } from '../../../correction/domain/rubric.ts';
import type { DiagnosticModelResult } from '../../../correction/ports/aiProvider.ts';
import { readEvaluationGradingResult } from '../../application/evaluationGradingResult.ts';
import { sumGradeScores } from '../../../shared/domain/scorePrecision.ts';
import type { AiModelProfile } from '../../../shared/domain/aiModelProfiles.ts';
import { gradeDiagramImages, gradeDiagramImagesBatch } from '../../../correction/ports/gradeDiagramImages.ts';
import { buildAssignmentContext } from '../../../correction/domain/assignmentContext.ts';
import { isNativeDecisionModel } from '../../../correction/domain/systemOneDecision.ts';
import { PILOT_PROTOCOL_ID, PILOT_QUESTION, PILOT_RUBRIC, PILOT_TITLE, isLocalPilotConfiguration } from '../../../evaluation/domain/pilotEvaluationProtocol.ts';
import { evaluateLogprobRadar } from '../../../evaluation/application/evaluateLogprobRadar.ts';
import { createDecisionDiagramShortcut, decisionHybridDiagramMethod, type DiagramDecisionRun } from '../../../correction/api/index.ts';
import { isLogprobRadarMethod, type LogprobRadarTrace } from '../../../evaluation/domain/logprobRadar.ts';
import { SCIENTIFIC_DIAGRAM_PROTOCOL_ID, diagramMethodLabels } from '../../../evaluation/domain/scientificDiagramProtocol.ts';
import type { DiagramGraphEvidence } from '../../../evaluation/domain/scientificDiagramBlindGraph.ts';
import {
  QUESTION_CONTRACT_PROTOCOL_ID, QUESTION_CONTRACT_QUESTION, QUESTION_CONTRACT_TITLE, questionContractRubric,
} from '../../../evaluation/domain/questionContractPilot.ts';
import { toDiagramLabObservabilityTraces } from '../../domain/observability.ts';
import { rubricAsJson } from '../rubric/rubricAsJson.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function createModelEvaluation({
  evaluationWorkspace, teacherWorkspace, copyPages, rubricImportState, modelSettings, workspaceRoute,
  correctionProgress, services, diagnosticHistory, evaluationHistory,
}: Pick<WorkspaceBindings,
  'evaluationWorkspace' | 'teacherWorkspace' | 'copyPages' | 'rubricImportState' | 'modelSettings' |
  'workspaceRoute' | 'correctionProgress' | 'services' | 'diagnosticHistory' | 'evaluationHistory'
>) {
  const {
    biologyCampaign, evaluationStageMode, radarTrial, evaluationVisualDirect, selectedEvaluationProfileIds,
    evaluationCancelledRef, evaluationAbortController, setModelEvaluationResults,
    setSuggestedEvaluationComparisonIds, setEvaluationArchiveStatus, setPendingEvaluationArchive,
    setEvaluationProgress, setEvaluationStage, setPilotMessage, pilotMemoryErrorRef, pilotStopRef,
    setEvaluationCriterion, setEvaluationWorkspaceStep, savedModelEvaluations,
  } = evaluationWorkspace;
  const { rubric } = teacherWorkspace;
  const {
    transcription, images, correctionMode, subjectImages, subjectTranscription, setTranscription,
  } = copyPages;
  const { question } = rubricImportState;
  const { aiModelProfiles } = modelSettings;
  const { setError } = workspaceRoute;
  const { setBusy, setIsAnalyzing, setAnalysisStage } = correctionProgress;
  const { releasePilotModels, service, evaluationVision } = services;
  const { setStreamedOutput, retainDiagramObservability } = diagnosticHistory;
  const { persistModelEvaluationRecord } = evaluationHistory;

  async function startModelEvaluation(options?: PilotRunOptions): Promise<ModelEvaluationRecord | undefined> {
    const campaignId = options && !options.diagram ? biologyCampaign.current : undefined;
    const runStage = options?.stage ?? evaluationStageMode;
    const runRubric = options?.diagram?.rubric ?? (options?.contractVariant ? questionContractRubric(options.contractVariant) : options ? PILOT_RUBRIC : rubric);
    const runValidation = validateRubric(runRubric);
    const runTranscription = options ? options.pilotCase.transcription : transcription;
    const runImages = options ? options.caseImages : images;
    const runQuestion = options?.diagram?.question ?? (options?.contractVariant ? QUESTION_CONTRACT_QUESTION : options ? PILOT_QUESTION : question);
    const runTitle = options?.diagram?.rubric.title ?? (options?.contractVariant ? QUESTION_CONTRACT_TITLE : options ? PILOT_TITLE : runRubric.title);
    const runDescription = '';
    const runLevel = options ? 'Université' : '';
    const runCorrectionMode = options ? 'integrated' as const : correctionMode;
    const runSubjectImages = options ? [] : subjectImages;
    const runSubjectTranscription = options ? null : subjectTranscription;
    const diagramMethod = options?.diagram?.method;
    const inspectionStrategy = isInspectionStrategy(diagramMethod) ? diagramMethod : undefined;
    const decisionHybrid = diagramMethod === decisionHybridDiagramMethod;
    const controlledDiagram = Boolean(options?.diagram && radarTrial.current?.comparisonId);
    const hybridDiagram = decisionHybrid || diagramMethod === 'direct-image-hybrid' || diagramMethod === 'direct-image-hybrid-zoom';
    const evaluationEndpoint = (profile: AiModelProfile) => {
      const { endpoint, apiCompatible } = profile.configuration;
      const transport = aiTransport(apiCompatible, endpoint);
      return (controlledDiagram || (inspectionStrategy || decisionHybrid) && transport === 'lmstudio-chat')
        ? endpointForTransport(endpoint, transport, 'lmstudio-responses') : endpoint;
    };
    const runVisualDirect = diagramMethod ? diagramMethod === 'direct-image-systemone' : (options ? false : evaluationVisualDirect);
    const runAssignmentId = options?.diagram ? 'pilot-' + SCIENTIFIC_DIAGRAM_PROTOCOL_ID : options?.contractVariant ? 'pilot-' + QUESTION_CONTRACT_PROTOCOL_ID : options ? 'pilot-' + PILOT_PROTOCOL_ID : 'laboratory-custom';
    const selectedProfiles = options?.profiles ?? aiModelProfiles.filter((profile) => selectedEvaluationProfileIds.includes(profile.id)).slice(0, 3);
    if (selectedProfiles.length < 1) { setError('Sélectionnez au moins une configuration enregistrée pour la tester.'); return; }
    if (!runValidation.valid) { setError(runValidation.errors.join(' ')); return; }
    if (runStage === 'analysis' && selectedProfiles.some((profile) => profile.configuration.correctionMethod === 'visual-decision')) {
      setError('Vision + Décisionnel direct nécessite les photos : choisissez « Parcours complet » et non « Analyse seule ».'); return;
    }
    if (runStage === 'analysis' && !runTranscription?.trim()) { setError('Pour évaluer l’analyse seule, lancez d’abord une lecture Vision et vérifiez sa transcription.'); return; }
    if (runStage !== 'analysis' && !runImages.length) { setError('Importez une copie avant de lancer une évaluation Vision.'); return; }
    if (runStage === 'integrated' && runCorrectionMode === 'separate' && !runSubjectImages.length && !runSubjectTranscription) { setError('Importez le sujet de référence pour ce mode de correction.'); return; }
    if (!options) evaluationCancelledRef.current = false;
    const abortController = options ? (evaluationAbortController.current ?? new AbortController()) : new AbortController();
    evaluationAbortController.current = abortController;
    if (evaluationCancelledRef.current || abortController.signal.aborted) return;
    setModelEvaluationResults([]);
    setSuggestedEvaluationComparisonIds(null);
    setEvaluationArchiveStatus('idle');
    setPendingEvaluationArchive(null);
    const measuredStages = runStage === 'vision' ? ['reading'] as const : runStage === 'analysis' ? ['analysis'] as const : ['reading', 'analysis'] as const;
    const directProfiles = (profile: AiModelProfile) => runStage === 'integrated' && (
      diagramMethod ? diagramMethod === 'direct-image-systemone'
        : profile.configuration.correctionMethod === 'visual-decision'
          || (runVisualDirect && profile.configuration.correctionMethod === 'decision'
            && canTryVisualDecision(profile.configuration))
    );
    const directGenerativeProfiles = (_profile: AiModelProfile) => runStage === 'integrated'
      && (Boolean(inspectionStrategy) || diagramMethod === 'graph-first-v1' || diagramMethod === 'graph-first-v2' || diagramMethod === 'direct-image-batch' || diagramMethod === 'direct-image-generative' || diagramMethod === 'direct-image-generative-thinking' || decisionHybrid || isLogprobRadarMethod(diagramMethod));
    // Only the diagram lab can override a saved visual-decision profile to test
    // its two-step System One text baseline. The teacher route is unchanged.
    const effectiveMethod = (profile: AiModelProfile) =>
      diagramMethod === 'vision-then-analysis' && profile.configuration.correctionMethod === 'visual-decision'
        ? 'decision' as const : profile.configuration.correctionMethod;
    const totalEvaluationSteps = selectedProfiles.reduce((sum, profile) =>
      sum + (diagramMethod !== 'graph-first-v1' && diagramMethod !== 'graph-first-v2' && (directProfiles(profile) || directGenerativeProfiles(profile)) ? 1 : measuredStages.length), 0);
    setEvaluationProgress({ completed: 0, total: selectedProfiles.length, currentConfiguration: null, status: 'running', completedSteps: 0, totalSteps: totalEvaluationSteps, currentStage: null });
    setEvaluationStage('preparing');
    setError('');
    setBusy(true);
    setIsAnalyzing(true);
    const graphEvidence = new Map<string, DiagramGraphEvidence>();
    const decisionTraces = new Map<string, DiagramDecisionRun>();
    const logprobTraces = new Map<string, LogprobRadarTrace>();
    const outputs = await runModelEvaluation({
      stages: [...measuredStages],
      stagesForConfiguration: (configuration) => {
        if (diagramMethod === 'graph-first-v1' || diagramMethod === 'graph-first-v2') return ['reading', 'analysis'];
        return configuration.directVisualDecision || configuration.directGenerativeVision ? ['analysis'] : [...measuredStages];
      },
      configurations: selectedProfiles.map((profile) => ({
        id: profile.id,
        name: profile.name,
        endpoint: evaluationEndpoint(profile),
        apiCompatible: profile.configuration.apiCompatible,
        omitReasoningParameter: profile.configuration.omitReasoningParameter,
        contextLength: profile.configuration.contextLength,
        apiKey: profile.configuration.apiKey,
        visionModel: profile.configuration.visionModel,
        analysisModel: profile.configuration.analysisModel,
        // Normal laboratory runs honor the saved profile. Only an explicit
        // Think OFF/ON comparison overrides the saved reasoning preference.
        thinking: diagramMethod
          ? diagramMethod === 'direct-image-generative-thinking' ||
            ((Boolean(inspectionStrategy) || hybridDiagram || options?.diagram?.respectProfileThinking === true) && profile.configuration.analysisThinking)
          : profile.configuration.analysisThinking,
        ...(diagramMethod === 'direct-image-generative-thinking' && typeof options?.diagram?.thinkSetting === 'string'
          ? { thinkingLevel: options.diagram.thinkSetting }
          : (!diagramMethod || inspectionStrategy || hybridDiagram || options?.diagram?.respectProfileThinking === true) &&
            profile.configuration.apiCompatible && profile.configuration.analysisThinking
            ? { thinkingLevel: profile.configuration.analysisReasoningEffort ?? 'medium' }
            : {}),
        gradingOutputTokens: profile.configuration.gradingOutputTokens,
        analysisTemperature: profile.configuration.analysisTemperature,
        analysisTopP: profile.configuration.analysisTopP,
        analysisTopK: profile.configuration.analysisTopK,
        criterionByCriterion: profile.configuration.criterionByCriterion,
        smartZoom: controlledDiagram ? false : decisionHybrid ? true : inspectionStrategy ? inspectionStrategy !== 'parallel-no-zoom'
          : isLogprobRadarMethod(diagramMethod) ? diagramMethod === 'direct-image-hybrid-zoom' : profile.configuration.smartZoom,
        smartZoomBudget: profile.configuration.smartZoomBudget,
        detailedJustifications: profile.configuration.detailedJustifications,
        multimodalPrefixMode: diagramMethod ? profile.configuration.multimodalPrefixMode : undefined,
        callScheduling: diagramMethod ? profile.configuration.callScheduling : undefined,
        sharedResponsesCorrection: Boolean(diagramMethod && !controlledDiagram && !inspectionStrategy && !isLogprobRadarMethod(diagramMethod) && profile.configuration.sharedResponsesCorrection && supportsSharedResponsesContext({ ...profile.configuration, endpoint: evaluationEndpoint(profile) })),
        ...diagramExecutionPlan(profile.configuration, diagramMethod, controlledDiagram, runRubric.criteria.length),
        inspectionConcurrency: profile.configuration.inspectionConcurrency,
        smartZoomRejections: profile.configuration.smartZoomRejections,
        smartZoomCopyBudget: profile.configuration.smartZoomCopyBudget,
        correctionMethod: effectiveMethod(profile),
        directVisualDecision: directProfiles(profile),
        directGenerativeVision: directGenerativeProfiles(profile),
      })),
      isCancelled: () => evaluationCancelledRef.current || abortController.signal.aborted,
      onProgress: (progress) => {
        if (evaluationAbortController.current === abortController) setEvaluationProgress({
          ...progress, status: abortController.signal.aborted ? 'cancelled' : progress.status,
        });
      },
      ...(options ? { onConfigurationSettled: async (configuration: ModelEvaluationConfiguration) => {
        // A remote OpenAI-compatible API or nonlocal Ollama does not expose a safe local unload endpoint.
        if (abortController.signal.aborted || !isLocalPilotConfiguration(configuration) || options?.retainModelAfterRun) return;
        setPilotMessage('Libération de la mémoire Ollama après « ' + configuration.name + ' »…');
        try {
          if (!releasePilotModels) throw new Error('Gestionnaire de mémoire Ollama indisponible.');
          const released = await awaitOrAbort(() => releasePilotModels(configuration, runStage), abortController.signal);
          setPilotMessage(released.length
            ? 'Mémoire libérée : ' + released.join(', ') + '. Préparation du profil suivant.'
            : 'Aucun modèle de « ' + configuration.name + ' » encore chargé ; suite du protocole.');
        } catch (cause) {
          if (abortController.signal.aborted) return;
          const reason = cause instanceof Error ? cause.message : String(cause);
          pilotMemoryErrorRef.current = 'Échec de libération de la mémoire après « ' + configuration.name
            + ' » : ' + reason + ' Arrêt de précaution avant de charger un autre modèle. Vérifiez « ollama ps ».';
          pilotStopRef.current = true;
          evaluationCancelledRef.current = true;
          setPilotMessage(pilotMemoryErrorRef.current);
        }
      } } : {}),
      execute: async (configuration, _isCancelled, onStage) => {
        setEvaluationStage('preparing');
        if (configuration.correctionMethod === 'visual-decision' && !canTryVisualDecision(configuration)) {
          throw new Error(/^tev1(?::|$)/i.test(configuration.analysisModel)
            ? 'TEV1 ne supporte pas les images dans System One : sélectionnez une méthode Vision puis Analyse, ou Clef-Flash.'
            : 'Le modèle choisi ne prend pas en charge les décisions directes sur images dans System One.');
        }
        if (runStage !== 'analysis' && !configuration.directVisualDecision && !configuration.directGenerativeVision && !configuration.visionModel.trim()) throw new Error('Le profil doit définir un modèle de vision pour cette expérience.');
        if (runStage !== 'analysis' && !configuration.directVisualDecision && !configuration.directGenerativeVision
          && !configuration.apiCompatible && isNativeDecisionModel(configuration.visionModel)) {
          throw new Error('Modèle décisionnel utilisé en Vision : « ' + configuration.visionModel
            + ' » ne prend pas en charge le chat (/api/chat). Configurez un modèle Vision distinct pour lire les images.');
        }
        if (runStage !== 'vision' && !configuration.analysisModel.trim()) throw new Error('Le profil doit définir un modèle d’analyse pour cette expérience.');
        if (runStage !== 'analysis' && !configuration.directVisualDecision && !configuration.directGenerativeVision) await awaitOrAbort(() => service.checkReady({ endpoint: configuration.endpoint, apiCompatible: configuration.apiCompatible, apiKey: configuration.apiKey, model: configuration.visionModel }, abortController.signal), abortController.signal);
        if (runStage !== 'vision') await awaitOrAbort(() => service.checkReady({ endpoint: configuration.endpoint, apiCompatible: configuration.apiCompatible, apiKey: configuration.apiKey, model: configuration.analysisModel }, abortController.signal), abortController.signal);
        let extractedTranscription = '';
        let raw = '';
        const startedAt = Date.now();
        let readingMs = 0;
        let analysisStartedAt: number | null = null;
        const previousDecisionRun = options?.diagram?.previousDecisionRun;
        const measuredRuns: DiagnosticModelResult[] = [...(previousDecisionRun?.diagnosticRuns ?? [])];
        const completedDecisionCriteria = new Map(previousDecisionRun?.proposal?.criteria.map(criterion => [criterion.criterionId, criterion]));
        let streamedOutput = '';
        const providerSettings = {
          endpoint: configuration.endpoint,
          apiCompatible: configuration.apiCompatible,
          omitReasoningParameter: configuration.omitReasoningParameter,
          contextLength: configuration.contextLength,
          apiKey: configuration.apiKey,
          visionModel: configuration.visionModel,
          analysisModel: configuration.analysisModel,
          gradingOutputTokens: configuration.gradingOutputTokens,
          analysisTemperature: configuration.analysisTemperature,
          analysisTopP: configuration.analysisTopP,
          analysisTopK: configuration.analysisTopK,
          thinking: configuration.thinking,
          ...(configuration.thinkingLevel ? { thinkingLevel: configuration.thinkingLevel } : {}),
          criterionByCriterion: configuration.criterionByCriterion,
          traceResponses: Boolean(inspectionStrategy || decisionHybrid),
          hybridVisualChoice: decisionHybrid,
          smartZoom: configuration.smartZoom,
          smartZoomBudget: configuration.smartZoomBudget,
          detailedJustifications: configuration.detailedJustifications,
          multimodalPrefixMode: configuration.multimodalPrefixMode,
          smartZoomRejections: configuration.smartZoomRejections,
          smartZoomCopyBudget: configuration.smartZoomCopyBudget,
          correctionMethod: configuration.correctionMethod,
          diagnosticStrategy: 'single' as const,
        };
        const provider = service.createProvider(providerSettings);
        const localSharedDiagramContext = !controlledDiagram && Boolean(configuration.sharedResponsesCorrection) &&
          supportsSharedResponsesContext(providerSettings);
        setStreamedOutput('');
        let sequentialProposal: GradingProposal | undefined;
        try {
          let gradingQuestion = runQuestion;
          if (diagramMethod === 'graph-first-v1' || diagramMethod === 'graph-first-v2') {
            onStage('reading');
            setEvaluationStage('reading');
            // V1 stays byte-for-byte compatible; V2 has its own validated
            // label -> physical line endpoint -> observed structure schema.
            const evidence = diagramMethod === 'graph-first-v2'
              ? await (async () => {
                const observe = evaluationVision.extractBlindDiagramGraphV2;
                if (!observe) throw new Error('Lecteur de relations V2 indisponible.');
                return extractDiagramGraphEvidenceV2(runImages, configuration.analysisModel, abortController.signal,
                  image => awaitOrAbort(() => observe(configuration.endpoint, configuration.analysisModel, image,
                    abortController.signal, {apiCompatible: !!configuration.apiCompatible, apiKey: configuration.apiKey ?? '',
                      omitReasoningParameter: configuration.omitReasoningParameter,
                      think: options?.diagram?.respectProfileThinking ? configuration.thinkingLevel ?? configuration.thinking : false}),
                  abortController.signal));
              })()
              : await (async () => {
                const observe = evaluationVision.extractBlindDiagramGraph;
                if (!observe) throw new Error('Extraction de graphe indisponible.');
                return extractDiagramGraphEvidence(runImages, configuration.analysisModel, abortController.signal,
                  image => awaitOrAbort(() => observe(configuration.endpoint, configuration.analysisModel, image,
                    abortController.signal, undefined, {apiCompatible: !!configuration.apiCompatible,
                      apiKey: configuration.apiKey ?? '', omitReasoningParameter: configuration.omitReasoningParameter, promptVariant: 'isolated-arrows-outside',
                      think: options?.diagram?.respectProfileThinking ? configuration.thinkingLevel ?? configuration.thinking : false}),
                  abortController.signal));
              })();
            graphEvidence.set(configuration.id, evidence);
            gradingQuestion += graphGradingContext(evidence);
            readingMs = Math.max(0, Date.now() - startedAt);
            analysisStartedAt = Date.now();
            onStage('analysis');
          }
          const gradingContext = buildAssignmentContext({ title: runTitle, description: runDescription, educationLevel: runLevel, question: gradingQuestion });
          const directDiagram = inspectionStrategy || diagramMethod === 'direct-image-batch' || diagramMethod === 'direct-image-generative' || diagramMethod === 'direct-image-generative-thinking';
          if (decisionHybrid) {
            const trace: DiagramDecisionRun = structuredClone(previousDecisionRun?.decisionHybrid ?? { decisions: {}, peakConcurrency: 0 });
            decisionTraces.set(configuration.id, trace);
            analysisStartedAt = startedAt;
            onStage('analysis');
            setEvaluationStage('grading');
            setAnalysisStage('grading');
            const shortcut = createDecisionDiagramShortcut(providerSettings, runImages, gradingContext,
              service.probeVisualChoice?.bind(service), trace);
            sequentialProposal = await awaitOrAbort(() => gradeDiagramImages(provider, {
              question: gradingContext, images: runImages, rubric: runRubric, signal: abortController.signal,
              callScheduling: configuration.callScheduling, localSharedDiagramContext,
              multimodalPrefixMode: configuration.multimodalPrefixMode,
              previousCriteria: previousDecisionRun?.proposal?.criteria, inspectionCheckpoint: options?.diagram?.inspectionCheckpoint,
              execution: { level: configuration.parallelLevel ?? 1, granularity: 'subcriterion',
                createProvider: () => service.createProvider(providerSettings) },
              inspectionConcurrency: configuration.inspectionConcurrency, smartZoomCopyBudget: configuration.smartZoomCopyBudget,
              smartZoomRejections: configuration.smartZoomRejections,
              onActiveDiagramWorkers: active => { trace.peakConcurrency = Math.max(trace.peakConcurrency, active); },
              onCriterionAttempt: ({ criterionId, subcriterionId, attempt, durationMs }) => {
                if (durationMs === undefined || !subcriterionId) return;
                const key = criterionId + '::' + subcriterionId;
                const initial = trace.decisions[key];
                if (initial?.fast) return;
                const times = trace.generativeMs ??= {};
                times[key] = (times[key] ?? 0) + Math.max(0, durationMs - (attempt === 1 && !previousDecisionRun?.decisionHybrid?.decisions[key] ? initial?.durationMs ?? 0 : 0));
              },
              onSubcriterion: ({ completed, total, title, proposal }) => {
                if (abortController.signal.aborted) return;
                if (proposal) completedDecisionCriteria.set(proposal.criterionId, proposal);
                setEvaluationCriterion(completed + '/' + total + ' terminés · ' + title);
              },
              onDiagnosticResult: result => { if (!abortController.signal.aborted) measuredRuns.push(result); },
            }, true, undefined, configuration.smartZoom, shortcut), abortController.signal);
            raw = JSON.stringify(sequentialProposal);
          } else if (isLogprobRadarMethod(diagramMethod)) {
            const trace: LogprobRadarTrace = { decisions: {}, fastCriteria: [], totalCriteria: runRubric.criteria.length, probes: 0, unavailable: false };
            logprobTraces.set(configuration.id, trace);
            analysisStartedAt = startedAt;
            onStage('analysis');
            setEvaluationStage('grading');
            setAnalysisStage('grading');
            sequentialProposal = await awaitOrAbort(() => evaluateLogprobRadar(diagramMethod, providerSettings, provider, {
              question: gradingContext, images: runImages, rubric: runRubric, signal: abortController.signal,
              callScheduling: configuration.callScheduling,
              multimodalPrefixMode: configuration.multimodalPrefixMode,
              ...(hybridDiagram ? {
                execution: { level: configuration.parallelLevel ?? 1, granularity: configuration.diagramGranularity,
                  createProvider: () => service.createProvider(providerSettings) },
                inspectionConcurrency: configuration.inspectionConcurrency, smartZoomCopyBudget: configuration.smartZoomCopyBudget,
                smartZoomRejections: configuration.smartZoomRejections,
              } : {}),
              onCriterion: (index, title, proposal) => {
                if (!proposal && !abortController.signal.aborted) setEvaluationCriterion((index + 1) + '/' + runRubric.criteria.length + ' · ' + title);
              },
              onSubcriterion: ({ completed, total, title }) => {
                if (!abortController.signal.aborted) setEvaluationCriterion(completed + '/' + total + ' terminés · ' + title);
              },
              onDiagnosticResult: result => { if (!abortController.signal.aborted) measuredRuns.push(result); },
            }, service.probeVisualLogprobs?.bind(service), trace), abortController.signal);
            raw = sequentialProposal ? JSON.stringify(sequentialProposal) : '';
          } else if (configuration.directGenerativeVision && directDiagram && (inspectionStrategy || configuration.criterionByCriterion || diagramMethod === 'direct-image-batch')) {
            const grade = inspectionStrategy
              ? (request: Parameters<typeof gradeDiagramImages>[1]) => gradeDiagramImages(provider, {
                ...request, smartZoomCopyBudget: configuration.smartZoomCopyBudget, smartZoomRejections: configuration.smartZoomRejections,
                inspectionConcurrency: configuration.inspectionConcurrency, historicalZoom: inspectionStrategy === 'parallel-historical-zoom',
                execution: { level: configuration.parallelLevel ?? 1, granularity: 'subcriterion', contextMode: 'independent',
                  createProvider: () => service.createProvider(providerSettings) },
              }, true, undefined, providerSettings.smartZoom)
              : diagramMethod === 'direct-image-batch'
              ? (request: Parameters<typeof gradeDiagramImages>[1]) => gradeDiagramImagesBatch(() => service.createProvider(providerSettings), request, configuration.smartZoom)
              : (request: Parameters<typeof gradeDiagramImages>[1]) => gradeDiagramImages(provider, {
                ...request,
                ...(configuration.multimodalPrefixMode || configuration.callScheduling === 'synchronized-waves' || localSharedDiagramContext ? { execution: { level: configuration.parallelLevel ?? 1,
                  granularity: localSharedDiagramContext ? 'subcriterion' : configuration.diagramGranularity,
                  createProvider: () => service.createProvider(providerSettings) }, localSharedDiagramContext } : {}),
              }, true, undefined, configuration.smartZoom);
            sequentialProposal = await awaitOrAbort(() => grade({
              question: gradingContext,
              images: structuredClone(runImages),
              rubric: runRubric,
              callScheduling: configuration.callScheduling,
              multimodalPrefixMode: configuration.multimodalPrefixMode,
              reviewDiagramFacts: radarTrial.current?.diagramFacts === 'first-pass' ? false : undefined,
              signal: abortController.signal,
              onCriterion: (index, title, proposal) => {
                if (proposal || abortController.signal.aborted) return;
                if (analysisStartedAt === null) {
                  analysisStartedAt = startedAt;
                  readingMs = 0;
                  onStage('analysis');
                  setEvaluationStage('grading');
                  setAnalysisStage('grading');
                }
                setEvaluationCriterion(`${index + 1}/${runRubric.criteria.length} · ${title}`);
              },
              onDiagnosticResult: result => {
                if (!abortController.signal.aborted) measuredRuns.push(result);
              },
            }), abortController.signal);
            raw = JSON.stringify(sequentialProposal);
          } else {
            raw = await awaitOrAbort(() => provider.generate({
              question: gradingContext,
              rubric: rubricAsJson(runRubric),
              ...(runStage === 'analysis' ? { transcription: runTranscription ?? '' } : {}),
              ...(runStage === 'vision' ? { visionOnly: true } : {}),
              ...(configuration.directVisualDecision ? { directVisualDecision: true } : {}),
              ...(configuration.directGenerativeVision ? { directGenerativeVision: true } : {}),
              images: runStage === 'analysis' ? [] : structuredClone(runImages),
              ...(configuration.directGenerativeVision && configuration.smartZoom ? { diagramConversation: {} } : {}),
              ...(runStage !== 'vision' && runCorrectionMode === 'separate' ? { subjectImages: structuredClone(runSubjectImages), ...(runSubjectTranscription ? { subjectTranscription: runSubjectTranscription } : {}) } : {}),
            }, (chunk) => { if (abortController.signal.aborted) return; streamedOutput += chunk; setStreamedOutput((current) => current + chunk); }, (stage) => {
              if (abortController.signal.aborted) return;
              const now = Date.now();
              if (stage === 'grading') { if (analysisStartedAt === null) { readingMs = configuration.directVisualDecision || configuration.directGenerativeVision ? 0 : Math.max(0, now - startedAt); analysisStartedAt = configuration.directVisualDecision || configuration.directGenerativeVision ? startedAt : now; } onStage('analysis'); setEvaluationStage('grading'); setAnalysisStage('grading'); setStreamedOutput(''); }
              else { onStage('reading'); setEvaluationStage('reading'); setAnalysisStage('reading'); }
            }, (text, kind) => {
              if (!abortController.signal.aborted && kind !== 'subject') extractedTranscription = text;
            }, (result) => { if (!abortController.signal.aborted) measuredRuns.push(result); }, undefined, undefined, undefined, abortController.signal), abortController.signal);
          }
        } catch (cause) {
          const failedAt = Date.now();
          if ((runStage === 'vision' || diagramMethod === 'graph-first-v1' || diagramMethod === 'graph-first-v2') && analysisStartedAt === null) readingMs = Math.max(0, failedAt - startedAt);
          const analysisMs = (previousDecisionRun?.analysisMs ?? 0) + (analysisStartedAt === null ? 0 : Math.max(0, failedAt - analysisStartedAt));
          const partialCriteria = runRubric.criteria.flatMap(criterion => {
            const result = completedDecisionCriteria.get(criterion.id);
            return result ? [result] : [];
          });
          const partialProposal: GradingProposal | null = partialCriteria.length ? {
            summary: 'Correction interrompue. Les résultats acquis restent disponibles.',
            criteria: partialCriteria,
            questionsForTeacher: partialCriteria.flatMap(criterion => criterion.questionForTeacher ? [criterion.questionForTeacher] : []),
            finalScore: sumGradeScores(partialCriteria.flatMap(criterion => criterion.assessmentStatus !== 'not-evaluated'
              ? [criterion.points] : (criterion.subcriteria ?? []).filter(sub => sub.assessmentStatus !== 'not-evaluated').map(sub => sub.points))),
            scoreIncomplete: true,
          } : null;
          const readingTokens = sumReportedTokensForStage(measuredRuns, 'reading');
          const analysisTokens = sumReportedTokensForStage(measuredRuns, 'analysis');
          const readingTokensPerSecond = calculateReportedTokensPerSecondForStage(measuredRuns, 'reading');
          const analysisTokensPerSecond = calculateReportedTokensPerSecondForStage(measuredRuns, 'analysis');
          const tokens = measuredRuns.some((run) => run.promptTokens !== undefined || run.generatedTokens !== undefined || run.totalTokens !== undefined)
            ? measuredRuns.reduce((sum, run) => sum + (run.totalTokens ?? (run.promptTokens ?? 0) + (run.generatedTokens ?? 0)), 0)
            : null;
          const partialValue = {
            transcription: extractedTranscription,
            raw: streamedOutput || measuredRuns[measuredRuns.length - 1]?.raw || '',
            score: null,
            proposal: partialProposal,
            readingMs,
            analysisMs,
            readingTokens,
            analysisTokens,
            readingTokensPerSecond,
            analysisTokensPerSecond,
            tokens,
            diagnosticRuns: measuredRuns,
            elapsedMs: failedAt - startedAt,
          };
          const error = new Error(cause instanceof Error ? cause.message : String(cause));
          Object.assign(error, { partialValue });
          throw error;
        } finally {
          setEvaluationCriterion('');
        }
        const analysisFinishedAt = Date.now();
        if (runStage === 'vision' && analysisStartedAt === null) readingMs = Math.max(0, analysisFinishedAt - startedAt);
        const analysisMs = (previousDecisionRun?.analysisMs ?? 0) + (analysisStartedAt === null ? 0 : Math.max(0, analysisFinishedAt - analysisStartedAt));
        setEvaluationStage('parsing');
        const { score, proposal: parsedProposal } = diagramMethod === 'direct-image-logprobs' ? { score: null, proposal: null } : sequentialProposal
          ? { score: sequentialProposal.scoreIncomplete ? null : sequentialProposal.finalScore, proposal: sequentialProposal }
          : readEvaluationGradingResult(
              runStage, raw, runRubric,
              configuration.correctionMethod === 'generative'
                ? (runStage === 'analysis' ? runTranscription ?? '' : extractedTranscription)
                : undefined,
            );
        const finishedAt = Date.now();
        const readingTokens = sumReportedTokensForStage(measuredRuns, 'reading');
        const analysisTokens = sumReportedTokensForStage(measuredRuns, 'analysis');
        const readingTokensPerSecond = calculateReportedTokensPerSecondForStage(measuredRuns, 'reading');
        const analysisTokensPerSecond = calculateReportedTokensPerSecondForStage(measuredRuns, 'analysis');
        const tokens = measuredRuns.some((run) => run.promptTokens !== undefined || run.generatedTokens !== undefined || run.totalTokens !== undefined) ? measuredRuns.reduce((sum, run) => sum + (run.totalTokens ?? (run.promptTokens ?? 0) + (run.generatedTokens ?? 0)), 0) : null;
        return { transcription: extractedTranscription, raw, score, proposal: parsedProposal, readingMs, analysisMs, readingTokens, analysisTokens, readingTokensPerSecond, analysisTokensPerSecond, tokens, diagnosticRuns: measuredRuns, elapsedMs: finishedAt - startedAt };
      },
    });
    setEvaluationProgress((current) => current ? { ...current, completed: outputs.length, currentConfiguration: null, status: abortController.signal.aborted ? 'cancelled' : 'running' } : current);
    setEvaluationStage('saving');
    if (runStage === 'vision' && !options) {
      const firstReadableResult = outputs.find((output) => output.status === 'success' && output.value?.transcription.trim());
      if (firstReadableResult?.value?.transcription) setTranscription(firstReadableResult.value.transcription);
    }
    const results = outputs.map((output) => ({
      ...(decisionTraces.has(output.configuration.id) ? { decisionHybrid: decisionTraces.get(output.configuration.id) } : {}),
      ...(logprobTraces.has(output.configuration.id) ? { logprobRadar: logprobTraces.get(output.configuration.id) } : {}),
      ...(graphEvidence.has(output.configuration.id) ? {graphEvidence: graphEvidence.get(output.configuration.id)} : {}),
      profileId: output.configuration.id,
      profileName: output.configuration.name,
      elapsedMs: output.elapsedMs,
      readingMs: output.value?.readingMs ?? 0,
      analysisMs: output.value?.analysisMs ?? 0,
      readingProviderMs: sumReportedProviderDurationForStage(output.value?.diagnosticRuns ?? [], 'reading'),
      analysisProviderMs: sumReportedProviderDurationForStage(output.value?.diagnosticRuns ?? [], 'analysis'),
      readingTokens: output.value?.readingTokens ?? null,
      analysisTokens: output.value?.analysisTokens ?? null,
      readingTokensPerSecond: output.value?.readingTokensPerSecond ?? null,
      analysisTokensPerSecond: output.value?.analysisTokensPerSecond ?? null,
      tokens: output.value?.tokens ?? null,
      status: output.status,
      transcription: runStage === 'analysis' ? runTranscription ?? '' : output.value?.transcription ?? '',
      raw: output.value?.raw ?? '',
      score: output.value?.score ?? null,
      proposal: output.value?.proposal ?? null,
      diagnosticRuns: output.value?.diagnosticRuns ?? [],
      directVisualDecision: output.configuration.directVisualDecision,
      ...(output.error ? { error: output.error } : {}),
    }));
    setModelEvaluationResults(results);
    // Render results immediately; IndexedDB writes must never block navigation.
    if (results.length > 0 && !options) setEvaluationWorkspaceStep('results');
    const savedRecord: ModelEvaluationRecord = {
      ...(inspectionStrategy ? { inspectionStrategy } : {}),
      ...(diagramMethod === 'direct-image-batch' ? { diagramBatch: true as const } : {}),
      ...(decisionHybrid ? { decisionHybridMethod: decisionHybridDiagramMethod } : {}),
      ...(isLogprobRadarMethod(diagramMethod) ? { logprobRadarMethod: diagramMethod } : {}),
      ...(diagramMethod === 'graph-first-v1' || diagramMethod === 'graph-first-v2'
        ? {graphFirst: true, graphVersion: diagramMethod === 'graph-first-v2' ? 'v2' as const : 'v1' as const} : {}),
      id: 'evaluation-' + Date.now() + (options ? '-' + options.pilotCase.id + '-' + runStage + (options.contractVariant ? '-' + options.contractVariant : '') : ''),
      completedAt: new Date().toISOString(),
      assignmentId: runAssignmentId,
      campaignId,
      assignmentTitle: runTitle.trim() || 'Devoir sans titre',
      question: runQuestion,
      rubricSnapshot: structuredClone(runRubric),
      correctionMode: runCorrectionMode,
      images: runStage === 'analysis' || options?.diagram ? [] : structuredClone(runImages),
      subjectImages: structuredClone(runSubjectImages),
      subjectTranscription: runSubjectTranscription,
      referenceTranscription: runStage === 'analysis' ? runTranscription : null,
      configurations: outputs.map(({ configuration: { apiKey: _key, ...applied } }) => applied),
      results,
      stage: runStage,
    };
    // The diagram lab does not save full evaluations or images; it DOES retain
    // each run's diagnostic calls for Observabilité, including failed responses.
    if (options?.diagram) {
      retainDiagramObservability(toDiagramLabObservabilityTraces(savedRecord, {
        caseId: options.diagram.caseId ?? 'libre',
        repetition: options.diagram.repetition ?? 1,
        imageCount: options.diagram.imageCount ?? runImages.length,
        methodLabel: diagramMethodLabels[options.diagram.method],
      }));
    } else {
      const previousComparable = savedModelEvaluations.find((record) => canCompareModelEvaluationRecords([record, savedRecord]));
      if (previousComparable) setSuggestedEvaluationComparisonIds([previousComparable.id, savedRecord.id]);
      await persistModelEvaluationRecord(savedRecord);
    }
    setEvaluationProgress((current) => current ? { ...current, completed: outputs.length, currentConfiguration: null, status: abortController.signal.aborted ? 'cancelled' : 'completed' } : current);
    if (evaluationAbortController.current === abortController) evaluationAbortController.current = null;
    setEvaluationStage('completed');
    setIsAnalyzing(false);
    setBusy(false);
    return savedRecord;
  }

  return {
    startModelEvaluation,
  };
}
