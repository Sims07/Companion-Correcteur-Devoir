import { operationalAiConfiguration, describeExecution, hasAdoptedDiagramStrategy } from '../../../correction/domain/operationalConfiguration.ts';
import { canTryVisualDecision } from '../../../shared/domain/decisionModelCapabilities.ts';
import { supportsLocalSystemOne } from '../../../shared/domain/lmStudioTransport.ts';
import { placeAnnotationsAfterRotation } from '../../../correction/domain/copyAnnotationFeature.ts';
import { parseGradingProposal, toReviewedCriteria, type GradingProposal, type CriterionProposal } from '../../../correction/domain/grading.ts';
import type { Rubric } from '../../../correction/domain/rubric.ts';
import { shouldRunScientificDiagramAnalysis, type ScientificDiagramAnalysis } from '../../../correction/domain/scientificDiagram.ts';
import { routeScientificPages } from '../../../correction/domain/scientificPageClassification.ts';
import { getConfidentDiagramRotation } from '../../../correction/domain/scientificPageOrientation.ts';
import { mergeScientificDiagramCriteria, partitionScientificRubric, shouldRunTeacherScientificDiagramWorkflow } from '../../../correction/domain/scientificRubricRouting.ts';
import { mergeDecisionScientificDiagramCriteria } from '../../../correction/domain/scientificDiagramDecisions.ts';
import type { DiagnosticModelResult, GradingProgressEvent, ImageInput } from '../../../correction/ports/aiProvider.ts';
import { buildDiagnosticScore } from '../../../evaluation/domain/diagnosticScore.ts';
import { resolveIdentifiedCopyLabel, type StudentIdentity } from '../../../correction/domain/studentIdentity.ts';
import { sumGradeScores } from '../../../shared/domain/scorePrecision.ts';
import { transcribeSubjectReference } from '../../../correction/application/transcribeSubjectReference.ts';
import { buildAssignmentContext } from '../../../correction/domain/assignmentContext.ts';
import type { TeacherAnnotationReviewDecision } from '../../../correction/domain/teacherAnnotations.ts';
import { correctScientificDiagramDirect, directDiagramAssignmentIssue } from '../../../correction/application/directScientificDiagramCorrection.ts';
import { createReviewTraceMetrics } from '../../../correction/domain/reviewMetrics.ts';
import { type TimingRecord, timingHistoryLimit } from '../diagnostics/diagnosticTimings.ts';
import { rubricAsJson } from '../rubric/rubricAsJson.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function createGradingSession({
  correctionProgress, workspaceRoute, reviewReadiness, teacherModels, teacherWorkspace, modelProfiles,
  modelSettings, copyReview, queueWorkspace, copyPages, evaluationWorkspace, diagnosticHistory,
  correctionQueueService, correctionOverview, services, rubricImportState,
}: Pick<WorkspaceBindings,
  'correctionProgress' | 'workspaceRoute' | 'reviewReadiness' | 'teacherModels' | 'teacherWorkspace' |
  'modelProfiles' | 'modelSettings' | 'copyReview' | 'queueWorkspace' | 'copyPages' | 'evaluationWorkspace' |
  'diagnosticHistory' | 'correctionQueueService' | 'correctionOverview' | 'services' | 'rubricImportState'
>) {
  const {
    activeCorrectionAbortController, setTeacherAnnotations, setBusy, setIsAnalyzing, setReadingElapsedMs,
    setAnalysisElapsedMs, setAnalysisStage, setCriterionProgressMessage, setModelResponseStarted,
    setPageProgress, setCriterionProgressPosition, setLastModelLoadDurationMs, setCriterionStatuses,
    setActiveCriterionId, setActiveAiWave, teacherAnnotationReviewResolver,
    setTeacherAnnotationReviewDecisions, setPendingTeacherAnnotationReview, setTimingHistory,
  } = correctionProgress;
  const { interfaceMode, setError } = workspaceRoute;
  const { existingTeacherExecution } = reviewReadiness;
  const { teacherExecution, teacherConfigurationIssue } = teacherModels;
  const {
    setShowAiSettings, setTeacherStep, foregroundExecution, rubric, isScientificDiagramAssignment,
    assignmentTitle, assignmentDescription, educationLevel, activeAssignmentId,
  } = teacherWorkspace;
  const { currentAiConfiguration } = modelProfiles;
  const { diagnosticThinking, diagnosticStrategy, secondAnalysisModel, arbitratorModel } = modelSettings;
  const {
    annotationInkColor, annotationInkColorApplied, foregroundDraft, setStudentIdentity, setProposal, setReview,
    setReviewMessage, setIsFinalized, setCopyAnnotations, detectTeacherAnnotations, setStudentLabel,
    setTeacherQuestions,
  } = copyReview;
  const { currentBackgroundJobId } = queueWorkspace;
  const {
    images, setTranscription, setSubjectTranscription, setPageClassifications, setScientificDiagramAnalysis,
    setScientificDiagramError, setRotationSuggestions, manualRotationAngles, scientificDiagramAnalysis,
    subjectTranscription, correctionMode, subjectImages, pageClassifications, originalImages,
    autoRotateScientificDiagrams, setImages, setManualRotationAngles, transcription,
  } = copyPages;
  const { diagnosticRuns, setDiagnosticRuns } = evaluationWorkspace;
  const {
    setCurrentTimingRecordId, setReferenceScoreInputs, setReferenceMessage, setStreamedOutput,
  } = diagnosticHistory;
  const { backgroundService } = correctionQueueService;
  const { validation } = correctionOverview;
  const { service, diagramAnalysisService } = services;
  const { question } = rubricImportState;

  async function gradeCopies(strategyOverride?: 'arbitrate-only') {
    if (activeCorrectionAbortController.current) return;
    const runExecution = interfaceMode === 'teacher'
      ? existingTeacherExecution ?? teacherExecution
      : undefined;
    if (interfaceMode === 'teacher' && !runExecution) {
      setError(teacherConfigurationIssue ?? 'Configurez votre serveur et choisissez un modèle principal.');
      setShowAiSettings(true);
      return;
    }
    const selected = runExecution ? operationalAiConfiguration(runExecution.standard) : currentAiConfiguration;
    const visualSettings = runExecution?.diagram;
    const { endpoint, apiCompatible, apiKey, visionModel, analysisModel, analysisThinking, omitReasoningParameter,
      transcriptionTokenLimit, transcriptionPromptMode, transcriptionRepeatPenalty, transcriptionPenaltyParameter,
      transcriptionFrequencyPenalty, criterionByCriterion } = selected;
    const { correctionMethod } = selected;
    const teacherThinking = runExecution?.standard ?? diagnosticThinking;
    if (annotationInkColor !== 'none' && !annotationInkColorApplied) {
      setError('Prévisualisez puis appliquez le retrait de la couleur des annotations avant de lancer la lecture et la correction.');
      setTeacherStep('copy');
      return;
    }
    const abortController = new AbortController();
    activeCorrectionAbortController.current = abortController;
    if (interfaceMode === 'teacher' && !currentBackgroundJobId && images.length > 0) {
      // Commit all photo pages BEFORE the first network request. Otherwise a
      // failed model call followed by Refresh can discard the only copy.
      try {
        await foregroundDraft.persistNow({ executionSnapshot: runExecution });
        if (abortController.signal.aborted) { activeCorrectionAbortController.current = null; return; }
        foregroundExecution.current = runExecution;
      } catch (cause) {
        activeCorrectionAbortController.current = null;
        setError('La copie ne peut pas être sauvegardée localement. La correction est suspendue pour éviter sa perte : ' +
          (cause instanceof Error ? cause.message : String(cause)));
        setTeacherStep('copy');
        return;
      }
    }
    const runStartedAt = Date.now();
    let readingStartedAt: number | null = null;
    let readingDurationMs: number | null = null;
    let analysisStartedAt: number | null = null;
    let analysisDurationMs: number | null = null;
    let outcome: TimingRecord['outcome'] = 'error';
    let diagnosticProposal: GradingProposal | null = null;
    const isFreshCorrection = strategyOverride !== 'arbitrate-only';
    if (isFreshCorrection) {
      setTranscription(null);
      setSubjectTranscription(null);
      setStudentIdentity(null);
      setTeacherAnnotations('');
      setPageClassifications(null);
      setScientificDiagramAnalysis(null);
      setScientificDiagramError('');
      setRotationSuggestions({});
    }
    const partialCriteria: CriterionProposal[] = [];
    const previousModelResults = strategyOverride === 'arbitrate-only' ? diagnosticRuns.filter((run) => run.kind === 'model') : [];
    const diagnosticResultsForHistory: DiagnosticModelResult[] = [...previousModelResults];
    const captureDiagramDiagnostic = (result: DiagnosticModelResult) => { diagnosticResultsForHistory.push(result); setDiagnosticRuns((current) => [...current, result]); };
    const diagramFallbacks = new Set<string>();
    const noteDiagramFallback = (id: string) => { diagramFallbacks.add(id); };
    let textImages = images;
    let textPageNumbers = images.map((_, index) => index + 1);
    let annotationRotationAngles = manualRotationAngles;
    let diagramImages: ImageInput[] = [];
    let diagramPageNumbers: number[] = [];
    let diagramAnalysisResult = isFreshCorrection ? null : scientificDiagramAnalysis;
    let gradedDiagrams: Parameters<typeof mergeScientificDiagramCriteria>[3];
    let effectiveSubjectTranscription: string | null = isFreshCorrection ? null : subjectTranscription;
    let classificationWasJustCreated = false;
    const rubricRouting = partitionScientificRubric(rubric);
    // A direct image decision evaluates the entire rubric on the supplied pages,
    // without splitting diagrams into a second AI pipeline.
    const gradingRubric: Rubric = interfaceMode === 'teacher' && correctionMethod !== 'visual-decision'
      ? { ...rubric, criteria: rubricRouting.textCriteria } : rubric;
    const diagramRubric: Rubric = { ...rubric, criteria: rubricRouting.diagramCriteria };
    setBusy(true);
    if ((interfaceMode === 'diagnostic' || (interfaceMode as string) === 'debug') && strategyOverride !== 'arbitrate-only') {
    }
    if (interfaceMode === 'diagnostic' || (interfaceMode as string) === 'debug') { setCurrentTimingRecordId(null); setReferenceScoreInputs({}); setReferenceMessage(''); }
    if (interfaceMode === 'teacher') { setShowAiSettings(false); setTeacherStep('progress'); }
    setIsAnalyzing(true);
    setReadingElapsedMs(null);
    setAnalysisElapsedMs(null);
    setAnalysisStage('checking');
    setCriterionProgressMessage('Préparation de la correction…');
    setCurrentTimingRecordId(null);
    setModelResponseStarted(false);
    setPageProgress({});
    setCriterionProgressPosition(null);
    setLastModelLoadDurationMs(null);
    setCriterionStatuses({});
    setActiveCriterionId(null);
    setProposal(null);
    setReview([]);
    setStreamedOutput('');
    setDiagnosticRuns(previousModelResults);
    setError('');
    setReviewMessage('');
    setIsFinalized(false);
    try {
      // Show immediate feedback before waiting for background jobs to finish.
      await backgroundService.pauseAndWait(strategyOverride === 'arbitrate-only' ? undefined : visionModel);
      if (!validation.valid) throw new Error(validation.errors.join(' '));
      if (!images.length) throw new Error('Importez au moins une photo ou un PDF de la copie.');
      if (correctionMethod === 'visual-decision') {
        if (!supportsLocalSystemOne({ apiCompatible, endpoint })) throw new Error('Choisissez une adresse locale Ollama ou LM Studio pour la décision sur image.');
        if (!canTryVisualDecision({ apiCompatible, analysisModel, correctionMethod })) throw new Error(/^tev1(?::|$)/i.test(analysisModel)
          ? 'TEV1 ne prend pas en charge les photos via System One. Choisissez « Décisionnelle — Vision puis System One texte » ou un modèle visuel comme Clef-Flash.'
          : 'Le modèle d’analyse ne prend pas en charge l’entrée image System One. Sélectionnez un modèle compatible comme Clef-Flash.');
      }
      if (strategyOverride !== 'arbitrate-only' && !isScientificDiagramAssignment) {
        const reading = { endpoint, apiCompatible, apiKey };
        const analysis = runExecution?.standard.decisionConnection ?? reading;
        const checkReading = !reading.apiCompatible && isFreshCorrection && correctionMethod !== 'visual-decision' && visionModel.trim();
        if (checkReading) await service.checkReady({ ...reading, model: visionModel.trim() }, abortController.signal);
        if (!analysis.apiCompatible && gradingRubric.criteria.length > 0 && analysisModel.trim()
          && (!checkReading || analysis.endpoint !== reading.endpoint || analysisModel.trim() !== visionModel.trim())) {
          await service.checkReady({ ...analysis, model: analysisModel.trim() }, abortController.signal);
        }
      }
      if (!isScientificDiagramAssignment && correctionMethod !== 'visual-decision' && shouldRunTeacherScientificDiagramWorkflow(interfaceMode) && diagramRubric.criteria.length > 0) {
        if (correctionMode === 'separate' && !effectiveSubjectTranscription) {
          if (!subjectImages.length) throw new Error('Importez le sujet de référence avant la notation des schémas.');
          setCriterionProgressMessage('Lecture du sujet de référence avant la notation des schémas…');
          const subjectReader = service.createProvider({
            endpoint, apiCompatible, apiKey, omitReasoningParameter, visionModel, analysisModel, thinking: analysisThinking,
            transcriptionTokenLimit, transcriptionPromptMode, transcriptionRepeatPenalty,
            transcriptionPenaltyParameter, transcriptionFrequencyPenalty,
          });
          effectiveSubjectTranscription = await transcribeSubjectReference(
            subjectReader, subjectImages, abortController.signal, captureDiagramDiagnostic,
          );
          setSubjectTranscription(effectiveSubjectTranscription);
        }
        try {
          let classifications = isFreshCorrection ? null : pageClassifications;
          if (!classifications || classifications.length !== images.length) {
            setCriterionProgressMessage('Détection du type et de l’orientation des pages…');
            classifications = await diagramAnalysisService.classifyPages({ images: textImages, model: visionModel, endpoint, apiKey, apiCompatible, omitReasoningParameter, onDiagnosticResult: captureDiagramDiagnostic, signal: abortController.signal });
            classificationWasJustCreated = true;
            const suggestions = await Promise.all(classifications.map(async (classification, index) => {
              const degrees = getConfidentDiagramRotation(classification, manualRotationAngles[index] !== undefined);
              const source = originalImages[index] ?? images[index];
              if (!degrees || manualRotationAngles[index] !== undefined || !source) return null;
              const rotated = await service.rotateImage(source, degrees);
              const preview = annotationInkColor !== 'none' && annotationInkColorApplied
                ? await service.eraseTeacherAnnotationColor(rotated, annotationInkColor)
                : rotated;
              return { index, degrees, preview };
            }));
            const pendingSuggestions = suggestions.filter((item): item is NonNullable<typeof item> => item !== null);
            const acceptedAutomaticRotations: Record<number, ImageInput> = {};
            const unverifiedSuggestions: Record<number, { degrees: 90 | 180 | 270; preview: ImageInput }> = {};
            for (const suggestion of pendingSuggestions) {
              if (autoRotateScientificDiagrams) {
                try {
                  const [verification] = await diagramAnalysisService.classifyPages({
                    images: [suggestion.preview], model: visionModel, endpoint, apiKey, apiCompatible, omitReasoningParameter,
                    onDiagnosticResult: captureDiagramDiagnostic,
                    signal: abortController.signal,
                  });
                  if (verification?.kind === 'scientific-diagram' && verification.confidence >= 0.9 && verification.suggestedRotation === 0 && (verification.orientationConfidence ?? 0) >= 0.92) {
                    acceptedAutomaticRotations[suggestion.index] = suggestion.preview;
                    continue;
                  }
                } catch {
                  if (abortController.signal.aborted) throw new DOMException('Traitement interrompu.', 'AbortError');
                  // A failed second check cancels automation; the teacher can still inspect the suggestion.
                }
              }
              unverifiedSuggestions[suggestion.index] = { degrees: suggestion.degrees, preview: suggestion.preview };
            }
            setRotationSuggestions(unverifiedSuggestions);
            if (Object.keys(acceptedAutomaticRotations).length > 0) {
              textImages = images.map((image, index) => acceptedAutomaticRotations[index] ?? image);
              setImages((current) => current.map((image, index) => acceptedAutomaticRotations[index] ?? image));
              const acceptedRotationAngles = Object.fromEntries(Object.keys(acceptedAutomaticRotations).map((key) => [Number(key), pendingSuggestions.find((item) => item.index === Number(key))?.degrees ?? 0]));
              setCopyAnnotations((current) => pendingSuggestions.reduce((notes, suggestion) =>
                acceptedAutomaticRotations[suggestion.index]
                  ? placeAnnotationsAfterRotation(notes, suggestion.index + 1, suggestion.degrees) : notes, current));
              annotationRotationAngles = { ...annotationRotationAngles, ...acceptedRotationAngles };
              setManualRotationAngles((current) => ({ ...current, ...acceptedRotationAngles }));
              setReviewMessage('Rotation automatique appliquée après un second contrôle confirmant une orientation droite.');
            } else {
              textImages = images;
            }
            setPageClassifications(classifications);
          }
          const routing = routeScientificPages(classifications, textImages.length);
          diagramPageNumbers = routing.diagramPageNumbers;
          diagramImages = diagramPageNumbers.map((pageNumber) => textImages[pageNumber - 1]);
          textPageNumbers = diagramRubric.criteria.length > 0 ? routing.textPageNumbers : textImages.map((_, index) => index + 1);
          textImages = textPageNumbers.map((pageNumber) => textImages[pageNumber - 1]);
          if (diagramImages.length > 0 && diagramRubric.criteria.length > 0 && shouldRunScientificDiagramAnalysis(diagramAnalysisResult)) {
            setCriterionProgressMessage(`${diagramImages.length} page(s) de schéma détectée(s) · correction scientifique spécialisée…`);
            setScientificDiagramError('');
            try {
              if (visualSettings && hasAdoptedDiagramStrategy(runExecution)) {
                const context = buildAssignmentContext({ title: assignmentTitle, description: assignmentDescription, educationLevel, question });
                const proposal = await correctScientificDiagramDirect(service, {
                  images: diagramImages, assignmentId: activeAssignmentId, copyId: currentBackgroundJobId ?? undefined,
                  rubric: { ...diagramRubric, criteria: diagramRubric.criteria.map(criterion => ({ ...criterion, analysisMode: 'scientific-diagram' })) },
                  question: effectiveSubjectTranscription ? context + '\nSujet de référence : ' + effectiveSubjectTranscription : context,
                  configuration: operationalAiConfiguration(visualSettings), signal: abortController.signal,
                  onDiagnosticResult: captureDiagramDiagnostic,
                  onGenerativeDiagramLeaf: noteDiagramFallback,
                });
                gradedDiagrams = { proposal, sourcePages: diagramPageNumbers };
              } else {
                const diagramResult = await diagramAnalysisService.analyze({
                  images: diagramImages,
                  pageNumbers: diagramPageNumbers,
                  totalPageCount: images.length,
                  question: buildAssignmentContext({ title: assignmentTitle, description: assignmentDescription, educationLevel, question }),
                  ...(effectiveSubjectTranscription ? { subjectTranscription: effectiveSubjectTranscription } : {}),
                  rubric: diagramRubric,
                  model: visualSettings?.analysisModel ?? visionModel,
                  endpoint: visualSettings?.endpoint ?? endpoint,
                  apiKey: visualSettings?.apiKey ?? apiKey,
                  apiCompatible: visualSettings?.apiCompatible ?? apiCompatible,
                  omitReasoningParameter: visualSettings?.omitReasoningParameter ?? omitReasoningParameter,
                  onDiagnosticResult: captureDiagramDiagnostic,
                  signal: abortController.signal,
                });
                diagramAnalysisResult = diagramResult;
                setScientificDiagramAnalysis(diagramResult);
              }
            } catch (cause) {
              if (abortController.signal.aborted) throw cause;
              const message = cause instanceof Error ? cause.message : 'La correction des schémas a échoué.';
              setScientificDiagramError(message);
              const manualFallback: ScientificDiagramAnalysis = {
                diagrams: diagramPageNumbers.map((pageNumber, index) => ({ id: 'diagram-' + (index + 1), pageNumber, diagramType: 'schéma', summary: '', criteria: [], uncertainties: [] })),
                criteria: [],
                overallUncertainties: [],
                warnings: ['Analyse des schémas indisponible : ' + message + '. Les critères graphiques sont à évaluer manuellement.'],
              };
              diagramAnalysisResult = manualFallback;
              // Keep failed fallback local to this run: a null persisted analysis allows an explicit retry.
            }
          }
          if (classificationWasJustCreated && diagramImages.length > 0 && transcription) setTranscription(null);
        } catch (cause) {
          if (abortController.signal.aborted) throw cause;
          setPageClassifications(null);
          setScientificDiagramError(cause instanceof Error ? cause.message : 'La détection des types de page a échoué. Le parcours textuel utilisera toutes les pages.');
          textImages = images;
        }
      }
      const shouldRunTextGrading = textImages.length > 0 && gradingRubric.criteria.length > 0;
      if (shouldRunTextGrading && correctionMethod === 'visual-decision' && correctionMode === 'separate'
        && !effectiveSubjectTranscription?.trim()) {
        throw new Error('Vision + Décisionnel direct ne transcrit pas le sujet : utilisez un devoir intégré ou préparez séparément la transcription du sujet.');
      }
      if (shouldRunTextGrading && correctionMethod !== 'visual-decision' && correctionMode === 'separate' && !subjectImages.length && (isFreshCorrection || !subjectTranscription)) throw new Error('Importez le sujet de référence pour ce mode de correction.');
      let textProposal: GradingProposal | null = null;
      if (isScientificDiagramAssignment) {
        const settings = visualSettings ?? selected;
        const issue = directDiagramAssignmentIssue(rubric, {
          endpoint: settings.endpoint, analysisModel: settings.analysisModel, correctionMethod: settings.correctionMethod,
        });
        if (issue) throw new Error(issue);
        analysisStartedAt = Date.now();
        setAnalysisStage('grading');
        setCriterionProgressMessage('Analyse directe des dessins par le modèle génératif…');
        textProposal = await correctScientificDiagramDirect(service, {
          images, assignmentId: activeAssignmentId, copyId: currentBackgroundJobId ?? undefined,
          rubric,
          question: buildAssignmentContext({ title: assignmentTitle, description: assignmentDescription, educationLevel, question }),
          configuration: {
            ...(visualSettings ? operationalAiConfiguration(visualSettings) : selected),
          },
          signal: abortController.signal,
          onDiagnosticResult: captureDiagramDiagnostic,
          onGenerativeDiagramLeaf: noteDiagramFallback,
          onAiWave: wave => setActiveAiWave(wave.finishedAt === undefined
            ? { number: wave.number, count: wave.calls.length } : undefined),
          onSubcriterion: event => {
            setCriterionProgressMessage(`Sous-critères ${event.completed}/${event.total} · ${event.title}`);
            if (event.proposal) {
              const index = partialCriteria.findIndex(item => item.criterionId === event.proposal!.criterionId);
              if (index >= 0) partialCriteria[index] = event.proposal;
              else partialCriteria.push(event.proposal);
            }
          },
          onCriterionFailure: (index, cause) => {
            const id = rubric.criteria[index]!.id;
            setCriterionStatuses(current => ({ ...current, [id]: 'failed' }));
            setError('Critère à reprendre · ' + rubric.criteria[index]!.title + ' · ' + String(cause));
          },
          onCriterion: (index, title, result) => {
            const id = rubric.criteria[index]!.id;
            setActiveCriterionId(result ? null : id);
            setCriterionStatuses(current => ({ ...current, [id]: result ? 'completed' : 'started' }));
            setCriterionProgressMessage(`Critère ${index + 1}/${rubric.criteria.length} · ${title} · ${result ? 'proposition reçue' : 'analyse en cours'}`);
            if (result) for (const criterion of result.criteria) {
              const position = partialCriteria.findIndex(item => item.criterionId === criterion.criterionId);
              if (position >= 0) partialCriteria[position] = criterion;
              else partialCriteria.push(criterion);
            }
          },
        });
        analysisDurationMs = Math.max(0, Date.now() - analysisStartedAt);
        setAnalysisElapsedMs(analysisDurationMs);
        setCriterionProgressMessage('Correction directe disponible : vérifiez les propositions du modèle.');
      } else if (shouldRunTextGrading) {
        const gradingTranscription = isFreshCorrection ? null : transcription;
        const directGradingTranscription = correctionMethod === 'visual-decision' ? null : gradingTranscription;
        let latestStudentTranscription: string | null = directGradingTranscription;
        // Ollama model metadata was checked above without loading the models.
        setAnalysisStage('reading');
        if (!directGradingTranscription) setCriterionProgressMessage('Chargement du modèle de lecture, cela peut prendre quelques minutes…');
        const provider = service.createProvider({ ...teacherThinking, endpoint, apiCompatible, apiKey, visionModel, transcriptionTokenLimit, transcriptionPromptMode, transcriptionRepeatPenalty, transcriptionPenaltyParameter, transcriptionFrequencyPenalty, analysisModel, criterionByCriterion, correctionMethod, ...((interfaceMode === 'diagnostic' || (interfaceMode as string) === 'debug') ? { diagnosticStrategy: strategyOverride ?? diagnosticStrategy, secondAnalysisModel, arbitratorModel, ...(strategyOverride === 'arbitrate-only' ? { diagnosticFirstResult: previousModelResults[0]?.raw, diagnosticSecondResult: previousModelResults[1]?.raw } : {}) } : {}) });
        const teacherAnnotationImages = detectTeacherAnnotations && correctionMethod !== 'visual-decision'
          ? await Promise.all(textPageNumbers.map(async (pageNumber) => {
            const pageIndex = pageNumber - 1;
            const image = originalImages[pageIndex] ?? images[pageIndex];
            const degrees = annotationRotationAngles[pageIndex] ?? 0;
            return degrees === 0 ? image : service.rotateImage(image, degrees as 90 | 180 | 270);
          }))
          : undefined;
        const raw = await provider.generate(
          { question: buildAssignmentContext({ title: assignmentTitle, description: assignmentDescription, educationLevel, question }), rubric: rubricAsJson(gradingRubric), images: textImages, pageNumbers: textPageNumbers, totalPageCount: images.length, identifyStudent: correctionMethod !== 'visual-decision' && !directGradingTranscription, ...(correctionMethod !== 'visual-decision' && images[0] ? { identityImage: images[0] } : {}), ...(correctionMethod !== 'visual-decision' && teacherAnnotationImages ? { teacherAnnotationImages, teacherAnnotationPageNumbers: textPageNumbers } : {}), detectTeacherAnnotations: correctionMethod !== 'visual-decision' && detectTeacherAnnotations, ...(correctionMode === 'separate' ? { ...(correctionMethod !== 'visual-decision' ? { subjectImages } : {}), ...(effectiveSubjectTranscription ? { subjectTranscription: effectiveSubjectTranscription } : {}) } : {}), ...(directGradingTranscription ? { transcription: directGradingTranscription } : {}) },
          (chunk) => { if (interfaceMode !== 'teacher') setStreamedOutput((current) => current + chunk); },
          (stage) => {
            const now = Date.now();
            if (stage === 'reading' && readingStartedAt === null) readingStartedAt = now;
            if (stage === 'grading') {
              if (readingStartedAt !== null && readingDurationMs === null) { readingDurationMs = now - readingStartedAt; setReadingElapsedMs(readingDurationMs); }
              analysisStartedAt = now;
              setModelResponseStarted(false);
              setLastModelLoadDurationMs(null);
              setCriterionProgressMessage('Chargement du modèle d’analyse, cela peut prendre quelques minutes…');
              setStreamedOutput('');
              if (interfaceMode === 'teacher') {
                setTeacherStep('review');
                if ((criterionByCriterion || correctionMethod === 'decision') && gradingRubric.criteria[0]) setActiveCriterionId(gradingRubric.criteria[0].id);
              }
            }
            setAnalysisStage(stage);
          },
          (extracted, kind) => {
            if (kind === 'subject') setSubjectTranscription(extracted);
            else if (kind === 'identity') {
              try {
                const identity = JSON.parse(extracted) as StudentIdentity;
                setStudentIdentity(identity);
                setStudentLabel((current) => resolveIdentifiedCopyLabel(current, identity, images[0]?.fileName));
                if (identity.confidence === 'medium') setReviewMessage('Identité de l’étudiant détectée avec une incertitude : confirmez le nom ou le numéro avant de finaliser.');
              } catch { setStudentIdentity(null); }
            }
            else if (kind === 'annotations') setTeacherAnnotations(extracted);
            else if (kind === 'warning') setError(extracted);
            else { latestStudentTranscription = extracted; setTranscription(extracted); }
          },
          (result) => { diagnosticResultsForHistory.push(result); setDiagnosticRuns((current) => [...current, result]); },
          (update) => {
            setCriterionStatuses((current) => ({ ...current, [update.criterionId]: update.status }));
            if (update.status === 'completed') setActiveCriterionId(criterionByCriterion || correctionMethod === 'decision' ? gradingRubric.criteria[update.index]?.id ?? null : null);
            else setActiveCriterionId(update.criterionId);
            setCriterionProgressMessage(`Critère ${update.index}/${update.total} · ${update.status === 'retrying' ? 'nouvel essai' : update.status === 'failed' ? 'à vérifier' : update.status === 'completed' ? 'proposition reçue' : 'analyse en cours'}`);
            if (update.status === 'completed' && update.proposal) {
              const existingIndex = partialCriteria.findIndex((item) => item.criterionId === update.criterionId);
              if (existingIndex >= 0) partialCriteria.splice(existingIndex, 1);
              partialCriteria.push(update.proposal);
              const orderedCriteria = [...partialCriteria].sort((left, right) => gradingRubric.criteria.findIndex((item) => item.id === left.criterionId) - gradingRubric.criteria.findIndex((item) => item.id === right.criterionId));
              const partialProposal: GradingProposal = {
                summary: 'Analyse en cours : les propositions sont affichées au fur et à mesure et restent à vérifier.',
                criteria: orderedCriteria,
                questionsForTeacher: orderedCriteria.flatMap((item) => item.questionForTeacher ? [item.questionForTeacher] : []),
                finalScore: sumGradeScores(orderedCriteria.map((item) => item.points)),
              };
              setProposal(partialProposal);
              setReview((current) => toReviewedCriteria(partialProposal).map((item) => current.find((existing) => existing.criterionId === item.criterionId) ?? item));
              setTeacherQuestions(partialProposal.questionsForTeacher.join('\\n'));
              if (interfaceMode === 'teacher') setTeacherStep('review');
            }
          },
          (candidates) => new Promise<TeacherAnnotationReviewDecision[]>((resolve) => {
            teacherAnnotationReviewResolver.current = resolve;
            setTeacherAnnotationReviewDecisions(Object.fromEntries(candidates.map((candidate) => [candidate.id, false])));
            setPendingTeacherAnnotationReview(candidates);
          }),
          (event: GradingProgressEvent) => {
            if (event.type === 'phase') setAnalysisStage(event.phase === 'preparation' ? 'checking' : event.phase);
            if (event.type === 'page') setPageProgress((current) => ({ ...current, [event.pageIndex]: event.status }));
            if (event.type === 'criterion') setCriterionProgressPosition({ index: event.criterionIndex, total: event.criterionTotal });
            if (event.type === 'model-load') setLastModelLoadDurationMs(event.durationMs);
            if (event.type === 'first-token') {
              setModelResponseStarted(true);
              setCriterionProgressMessage(event.role === 'reading' ? `Lecture de la page ${event.pageIndex ?? 1}…` : 'Analyse en cours…');
            }
          },
          abortController.signal,
        );
        if (analysisStartedAt !== null) { analysisDurationMs = Math.max(0, Date.now() - analysisStartedAt); setAnalysisElapsedMs(analysisDurationMs); }
        textProposal = parseGradingProposal(raw, gradingRubric, correctionMethod === 'generative' ? latestStudentTranscription ?? undefined : undefined);
      } else {
        analysisStartedAt = Date.now();
        setAnalysisStage('grading');
        setTeacherStep('review');
        setCriterionProgressMessage('Les critères graphiques sont évalués directement sur les schémas ; les critères textuels sans page rédigée restent à vérifier.');
      }
      const parsed = isScientificDiagramAssignment ? textProposal : interfaceMode === 'teacher' && correctionMethod !== 'visual-decision'
        ? (correctionMethod === 'decision' && !gradedDiagrams
          ? mergeDecisionScientificDiagramCriteria(rubric, textProposal, diagramAnalysisResult)
          : mergeScientificDiagramCriteria(rubric, textProposal, diagramAnalysisResult, gradedDiagrams))
        : textProposal;
      if (!parsed) throw new Error('Aucune proposition de correction exploitable n’a été produite.');
      diagnosticProposal = parsed.scoreIncomplete ? null : parsed;
      setProposal(parsed);
      setReview((current) => toReviewedCriteria(parsed).map((item) => current.find((existing) => existing.criterionId === item.criterionId) ?? item));
      setTeacherQuestions(parsed.questionsForTeacher.join('\\n'));

      const assessed = new Set(parsed.criteria.filter(c => c.assessmentStatus !== 'not-evaluated').map(c => c.criterionId));
      setCriterionStatuses(Object.fromEntries(rubric.criteria.map(c => [c.id, assessed.has(c.id) ? 'completed' : 'failed'])));
      if (interfaceMode === 'teacher') setTeacherStep('review');
      outcome = 'success';
    } catch (cause) {
      if (interfaceMode === 'teacher') setTeacherStep(textImages.length === 0 || partialCriteria.length > 0 || analysisStartedAt !== null ? 'review' : 'copy');
      if (isScientificDiagramAssignment && partialCriteria.length) {
        const accepted = rubric.criteria.flatMap(c => partialCriteria.filter(item => item.criterionId === c.id));
        const partial: GradingProposal = { summary: 'Correction partielle à vérifier.', criteria: accepted,
          scoreIncomplete: true, finalScore: sumGradeScores(accepted.filter(c => c.assessmentStatus !== 'not-evaluated').map(c => c.points)),
          questionsForTeacher: accepted.flatMap(c => c.questionForTeacher ? [c.questionForTeacher] : []) };
        setProposal(partial);
        setReview(toReviewedCriteria(partial));
      }
      if (abortController.signal.aborted) setReviewMessage('Correction arrêtée. Les éléments déjà lus restent disponibles ; vous pouvez relancer la correction.');
      else setError(cause instanceof Error ? cause.message : 'La correction a échoué.');
    } finally {
      const finishedAt = Date.now();
      if (readingDurationMs !== null) setReadingElapsedMs(readingDurationMs);
      if (analysisStartedAt !== null) setAnalysisElapsedMs(analysisDurationMs ?? Math.max(0, finishedAt - analysisStartedAt));
      const diagnosticScore = diagnosticProposal ? buildDiagnosticScore(diagnosticProposal, rubric) : null;
      const record: TimingRecord = {
        id: String(finishedAt) + '-' + String(images.length),
        completedAt: new Date(finishedAt).toISOString(),
        visionModel,
        analysisModel,
        thinking: analysisThinking,
        correctionMode,
        correctionMethod,
        pageCount: images.length + (correctionMode === 'separate' ? subjectImages.length : 0),
        criterionCount: rubric.criteria.length,
        readingSeconds: readingDurationMs === null ? (readingStartedAt === null ? null : Math.round((finishedAt - readingStartedAt) / 1000)) : Math.round(readingDurationMs / 1000),
        analysisSeconds: analysisStartedAt === null ? null : Math.round((finishedAt - analysisStartedAt) / 1000),
        totalSeconds: Math.round((finishedAt - runStartedAt) / 1000),
        outcome,
        modelScore: diagnosticScore?.modelScore ?? null,
        criterionScores: diagnosticScore?.criterionScores ?? [],
        assignmentId: activeAssignmentId,
        assignmentTitle: assignmentTitle.trim() || 'Devoir sans titre',
        rubricSnapshot: structuredClone(rubric),
        diagnosticStrategy: interfaceMode === 'diagnostic' || (interfaceMode as string) === 'debug' ? (strategyOverride === 'arbitrate-only' ? 'arbitrate' : diagnosticStrategy) : 'single',
        diagnosticRuns: diagnosticResultsForHistory,
        ...(runExecution && { execution: describeExecution(runExecution, [...diagramFallbacks]) }),
        reviewMetrics: createReviewTraceMetrics(diagnosticProposal ? toReviewedCriteria(diagnosticProposal) : [], rubric.criteria),
      };
      setCurrentTimingRecordId(record.id);
      setTimingHistory((current) => {
        const next = [record, ...current].slice(0, timingHistoryLimit);
        return next;
      });
      setIsAnalyzing(false);
      setActiveAiWave(undefined);
      setBusy(false);
      if (activeCorrectionAbortController.current === abortController) activeCorrectionAbortController.current = null;
      if (!abortController.signal.aborted) backgroundService.resume(activeAssignmentId);
    }
  }

  return {
    gradeCopies,
  };
}
