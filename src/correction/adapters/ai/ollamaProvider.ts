import { GradingResponseFailure } from '../../../shared/domain/gradingDiagnostics.ts';
import { SharedResponsesContextLost, supportsSharedResponsesContext, type SharedResponsesParent } from '../../../shared/domain/sharedResponsesContext.ts';
import { createDiagramFactReview } from './diagramFactReview.ts';
import { gradingTarget, publishGradingDiagnostic, type GradingCallDiagnostic } from '../../../shared/ports/gradingDiagnostics.ts';
import { discoverCompatibleModels } from '../../../shared/adapters/ai/compatibleModelDiscovery.ts';
import { aiTransport, supportsLocalSystemOne } from '../../../shared/domain/lmStudioTransport.ts';
import { arrowContext } from '../../../shared/adapters/image/arrowContext.ts';
import { questionGroups, scopedCriterionInput } from '../../domain/questionContract.ts';
import { MODEL_READINESS_PROBE_PROMPT } from '../../../shared/adapters/ai/prompts/modelProbePrompt.ts';
import { buildArbitrationPrompt, buildArbitrationRepairPrompt, buildIncrementalGradingRepairPrompt, buildGradingRepairPrompt } from './prompts/repairPrompts.ts';
import { buildSubjectReferencePrompt, buildStudentIdentityFallbackPrompt, buildTeacherAnnotationRepairPrompt } from './prompts/visionPrompts.ts';
import { buildFullGradingPrompt } from './prompts/fullGradingPrompt.ts';
import { buildDirectDiagramPrompt, buildDirectDiagramPointRepairPrompt, buildDirectDiagramPointsRepairPrompt, directDiagramPrefix } from './prompts/directDiagramPrompt.ts';
import { prepareVisionPages, resizeVisionImage } from '../../../shared/adapters/image/resizeVisionImage.ts';
import { holdUncertainGlobalDiagramGrade, directDiagramSchema, parseDirectDiagramOutput, findInvalidDiagramPoints, directDiagramPointRepairSchema, directDiagramPointsRepairSchema, applyDirectDiagramPointRepair, applyDirectDiagramPointsRepair, diagramInvalidPointMarkers, directDiagramGenerationTokenLimit } from './directDiagramOutput.ts';
import { buildTranscriptionPrompt, buildStudentIdentityPrompt, buildTeacherAnnotationPrompt } from './prompts/visionPrompts.ts';
import { requireCorrectionMethodAvailable } from '../../../shared/domain/correctionMethod.ts';
import { isVisualDecisionModel, prepareSystemOneRubric, scoreSystemOneRubric } from '../../domain/systemOneDecision.ts';
import { requestSystemOneDecision } from './systemOneTransport.ts';
import type { CriterionAnalysisUpdate, DiagnosticModelResult, GradingProgressEvent, GradingProvider, GradingRequest, ImageInput, OllamaSettings } from '../../ports/aiProvider.ts';
import { parseGradingProposal } from '../../domain/grading.ts';
import { reconcileIncrementalScore } from '../../domain/incrementalGradingReconciliation.ts';
import { incrementalGenerationTokenLimit, isIncrementalGenerationLimitError } from '../../domain/incrementalGenerationBudget.ts';
import { normalizeGradeScore, sumGradeScores } from '../../../shared/domain/scorePrecision.ts';
import { getRubricSubcriteria, type RubricCriterion } from '../../domain/rubric.ts';
import { parseStudentIdentityResponse } from '../../domain/studentIdentity.ts';
import { criterionLevels, runCriterionWorkers } from '../../../ai-engine/api/execution.ts';
import { buildIncrementalCriterionPrompt, compactCriterionContext } from './gradingPrompts.ts';
import { SCIENTIFIC_DIAGRAM_MAIN_TITLE_RULE } from '../../domain/scientificDiagramObservation.ts';
import { resolveCloseDiagnosticCriteria } from '../../domain/diagnosticResolution.ts';
import { parseArbitrationDecisions } from '../../domain/arbitrationDecision.ts';
import { parseModelJson } from '../../../shared/domain/modelJson.ts';
import { sendLmStudioDiagramTurn } from '../../../shared/adapters/ai/lmStudioDiagramChat.ts';
import { sendLmStudioZoomDiagramTurn, type ZoomConversation } from '../../../shared/adapters/ai/lmStudioDiagramZoom.ts';
import { createOpenAiCompatibleFetch } from '../../../shared/adapters/ai/openAiCompatibleTransport.ts';
import { currentFetch } from '../../../shared/adapters/ai/currentFetch.ts';
import { cropStudentIdentityHeader } from './studentIdentityImage.ts';
import { annotateNetworkRequest } from '../../../shared/ports/networkRequestMetadata.ts';
import { formatTeacherAnnotations, isDeletionOnlyTranscription, parseTeacherAnnotationDetection, removeConfirmedTeacherAnnotation, type TeacherAnnotationReviewCandidate, type TeacherAnnotationReviewDecision } from '../../domain/teacherAnnotations.ts';
import { readOllamaStream, cleanTranscription, type OllamaChatResponse } from './ollamaStream.ts';
import { normalizedEndpoint } from './ollamaModels.ts';
import { gradingSchemas } from './gradingSchemas.ts';
import { createGradingStream } from './gradingStream.ts';

export { checkOllamaReady, unloadOllamaModel, prewarmOllamaModel, listOllamaModels } from './ollamaModels.ts';
export { readOllamaStream } from './ollamaStream.ts';
export { importRubricImageWithOllama } from './ollamaRubricImport.ts';
export { buildTranscriptionPrompt, buildStudentIdentityPrompt, buildTeacherAnnotationPrompt };

export function createOllamaProvider(
  settings: OllamaSettings,
  fetchImpl: typeof fetch = currentFetch,
): GradingProvider {
  const requestedModels = new Set<string>();
  const createProviderFetch = (activeRequestPayloads: unknown[]) => settings.apiCompatible
    ? createOpenAiCompatibleFetch({
        endpoint: settings.endpoint,
        apiKey: settings.apiKey ?? '',
        repetitionPenaltyParameter: settings.transcriptionPenaltyParameter,
        frequencyPenalty: settings.transcriptionFrequencyPenalty,
        omitReasoningParameter: settings.omitReasoningParameter,
        onRequest: (payload) => { try { activeRequestPayloads?.push(JSON.parse(payload)); } catch { activeRequestPayloads?.push({ preview: payload }); } },
      }, fetchImpl)
    : fetchImpl;
  // A saved OFF always wins over a previously chosen effort level.
  const gradingOutputTokens = settings.apiCompatible ? settings.gradingOutputTokens : undefined;
  const analysisThink = settings.thinking ? (settings.thinkingLevel ?? true) : false;
  const diagramTransport = aiTransport(settings.apiCompatible === true, settings.endpoint);
  const nativeDiagramTransport = diagramTransport === 'lmstudio-responses' || diagramTransport === 'lmstudio-chat';
  const provider: GradingProvider = {
    prepareVisionPages,
    arrowContext,
    ...(nativeDiagramTransport ? {
      async probeDiagramModel(signal?: AbortSignal, onRound?: GradingRequest['onResponsesRound']) {
        const endpoint = normalizedEndpoint(settings.endpoint);
        const model = settings.analysisModel?.trim() || settings.model?.trim() || '';
        if (!model) throw new Error('Choisissez un modèle d’analyse.');
        const deadline = AbortSignal.timeout(30_000);
        const probeSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
        const turn = { model, store: false, onRound, contextRole: 'readiness' as const, think: false, options: { num_predict: 1 },
          omitReasoningParameter: settings.omitReasoningParameter, contextLength: settings.contextLength,
          messages: [{ content: MODEL_READINESS_PROBE_PROMPT }] };
        const init = annotateNetworkRequest({ method: 'POST', signal: probeSignal }, 'Vérifier la disponibilité du modèle de correction', model);
        try {
          const response = diagramTransport === 'lmstudio-responses' || settings.smartZoom
            ? await sendLmStudioZoomDiagramTurn(endpoint, settings.apiKey ?? '', {}, turn, [], init, fetchImpl, () => {}, undefined, false)
            : await sendLmStudioDiagramTurn(endpoint, settings.apiKey ?? '', {}, turn, init, fetchImpl, () => {});
          if (!response.ok) throw new Error('Vérification du modèle de correction · HTTP ' + response.status);
          await readOllamaStream(response);
          probeSignal.throwIfAborted();
        } catch (cause) {
          signal?.throwIfAborted();
          if (deadline.aborted) throw new Error('Délai de vérification du modèle de correction dépassé.');
          throw cause;
        }
      },
    } : {}),
    ...(supportsSharedResponsesContext(settings) ? {
      async prepareSharedDiagramParent(input, signal, onRound) {
        const model = settings.analysisModel?.trim() || settings.model?.trim() || '';
        if (!model) throw new Error('Choisissez un modèle d’analyse.');
        const conversation: { responseId?: string } = {};
        const deadline = AbortSignal.timeout(120_000);
        const response = await sendLmStudioZoomDiagramTurn(settings.endpoint, settings.apiKey ?? '', conversation, {
          model, store: true, contextRole: 'parent', onRound, think: false, options: { num_predict: 16 },
          omitReasoningParameter: settings.omitReasoningParameter,
          multimodalPrefix: directDiagramPrefix({ question: input.question, rubric: '' }),
          messages: [{ content: [input.hints.trim(), 'Pour ce message uniquement, réponds exactement OK. Attends la prochaine demande avant toute analyse ou notation.'].filter(Boolean).join('\n\n'),
            images: input.images.map(image => 'data:' + image.mimeType + ';base64,' + image.base64) }],
        }, [], annotateNetworkRequest({ signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
          redirect: 'error', credentials: 'omit' }, 'Créer le contexte mère synthétique', model), fetchImpl, () => {}, undefined, false);
        if (!response.ok) throw new Error('Création du contexte mère · HTTP ' + response.status);
        const final = JSON.parse(await response.text());
        signal?.throwIfAborted();
        if (final.provider_status !== 'completed' || final.message?.content?.trim() !== 'OK' || !conversation.responseId) {
          throw new Error('Le contexte mère n’a pas été confirmé par une réponse Responses terminée avec OK.');
        }
        return { responseId: conversation.responseId, endpoint: normalizedEndpoint(settings.endpoint), model };
      },
    } : {}),
    id: settings.apiCompatible ? 'openai-compatible' : 'ollama',
    async prepareDiagramContext(images, signal) {
      const endpoint = normalizedEndpoint(settings.endpoint);
      const transport = aiTransport(settings.apiCompatible === true, endpoint);
      if (transport !== 'lmstudio-responses' && transport !== 'lmstudio-chat') return undefined;
      const conversation: { responseId?: string } = {};
      const photos: string[] = [];
      for (const image of images) {
        const prepared = await resizeVisionImage(image, undefined, signal);
        photos.push('data:' + prepared.mimeType + ';base64,' + prepared.base64);
      }
      const turn = { model: settings.analysisModel ?? '', think: false, options: {},
        omitReasoningParameter: settings.omitReasoningParameter, contextLength: settings.contextLength,
        messages: [{ content: 'Conserve ces pages pour les questions suivantes. Réponds simplement OK.', images: photos }] };
      const init = annotateNetworkRequest({ method: 'POST', signal }, 'Préparer la copie pour les critères', turn.model);
      const response = transport === 'lmstudio-responses' || settings.smartZoom
        ? await sendLmStudioZoomDiagramTurn(endpoint, settings.apiKey ?? '', conversation, turn, [], init, fetchImpl, () => {}, undefined, false)
        : await sendLmStudioDiagramTurn(endpoint, settings.apiKey ?? '', conversation, turn, init, fetchImpl, () => {});
      if (!response.ok) throw new Error('Préparation du contexte de la copie · HTTP ' + response.status);
      await response.text();
      signal?.throwIfAborted();
      if (!conversation.responseId) throw new Error('Le serveur ne fournit pas de contexte pour les critères parallèles.');
      return conversation.responseId;
    },
    async generate(request: GradingRequest, onChunk?: (chunk: string) => void, onStage?: (stage: 'reading' | 'grading') => void, onTranscription?: (transcription: string, kind?: 'copy' | 'subject' | 'annotations' | 'warning' | 'identity') => void, onDiagnosticResult?: (result: DiagnosticModelResult) => void, onCriterionUpdate?: (update: CriterionAnalysisUpdate) => void, onTeacherAnnotationReview?: (candidates: TeacherAnnotationReviewCandidate[]) => Promise<TeacherAnnotationReviewDecision[]>, onProgress?: (event: GradingProgressEvent) => void, signal?: AbortSignal): Promise<string> {
      if (!request.visionOnly) requireCorrectionMethodAvailable(settings.correctionMethod ?? 'generative', new Set(['generative', 'decision', 'visual-decision']));
      const endpoint = normalizedEndpoint(settings.endpoint);
      const providerName = settings.apiCompatible ? 'API compatible OpenAI' : 'Ollama';
      const visionOnly = request.visionOnly === true;
      const directVisualDecision = !visionOnly && (request.directVisualDecision === true || settings.correctionMethod === 'visual-decision');
      const decisionConnection = !directVisualDecision && settings.decisionConnection ? settings.decisionConnection : settings;
      const directGenerativeVision = !visionOnly && request.directGenerativeVision === true;
      const transport = aiTransport(settings.apiCompatible === true, endpoint);
      const responses = transport === 'lmstudio-responses';
      const sharedParent = request.sharedDiagramParent;
      if (sharedParent && (!(request.syntheticDiagramExperiment || request.localSharedDiagramContext) || !directGenerativeVision || !supportsSharedResponsesContext(settings) ||
        sharedParent.endpoint !== endpoint || sharedParent.model !== (settings.analysisModel?.trim() || settings.model?.trim()))) {
        throw new Error('Le contexte mère exige un serveur Responses local et une correction générative directe.');
      }
      const stablePrefix = directGenerativeVision && (settings.multimodalPrefixMode || sharedParent) ? directDiagramPrefix(request) : undefined;
      const chat: ZoomConversation | undefined = directGenerativeVision && (responses || transport === 'lmstudio-chat')
        ? request.diagramConversation ?? (responses || stablePrefix ? {} : undefined) : undefined;
      const stableConversation: typeof chat = chat && stablePrefix && !sharedParent ? { adaptive: chat.adaptive } : undefined;
      const sharedConversation: ZoomConversation | undefined = sharedParent ? { ...chat, responseId: sharedParent.responseId } : undefined;
      const usesResponses = Boolean(chat && (responses || settings.smartZoom === true));
      // Preserve the original photo before the transport-wide 1300px resize.
      // Only on-demand tool calls may inspect these bytes; never log or export them.
      const originalDiagramImages = directGenerativeVision ? request.images : undefined;
      onProgress?.({ type: 'phase', phase: 'preparation' });
      const hasTranscription = Boolean(request.transcription?.trim());
      if (!visionOnly && !directVisualDecision && !directGenerativeVision && !hasTranscription && !(settings.visionModel?.trim() || settings.model?.trim())) throw new Error('Choisissez un modèle de lecture pour transcrire les images.');
      if (!visionOnly && !(settings.analysisModel?.trim() || settings.model?.trim())) throw new Error('Choisissez un modèle d’analyse pour noter la transcription.');
      if (visionOnly && !(settings.visionModel?.trim() || settings.model?.trim())) throw new Error('Choisissez un modèle de vision pour évaluer la lecture des images.');
      const visionModel = settings.visionModel?.trim() || settings.model?.trim() || '';
      const analysisModel = settings.analysisModel?.trim() || settings.model?.trim() || '';
      const useTwoModels = Boolean(settings.visionModel?.trim() && settings.analysisModel?.trim());
      // The explicit correction method, never the model name, selects the grading API.
      // Only local System One transports may receive a decision request.
      if (!visionOnly && (settings.correctionMethod === 'decision' || settings.correctionMethod === 'visual-decision') && !supportsLocalSystemOne(decisionConnection)) {
        throw new Error('La correction décisionnelle requiert l’API /v1/systemone d’Ollama local. Choisissez Ollama local ou une adresse locale LM Studio (Chat natif ou Responses) ; aucune conversion en appel Chat n’est effectuée.');
      }
      if (directGenerativeVision && (settings.correctionMethod !== 'generative' || directVisualDecision || !request.images?.length || hasTranscription || request.detectTeacherAnnotations || request.identifyStudent)) {
        throw new Error('Le test génératif direct exige une configuration générative, des images et aucune transcription préalable.');
      }
      if (directVisualDecision) {
        if (!['decision', 'visual-decision'].includes(settings.correctionMethod ?? '') || !supportsLocalSystemOne(settings)) {
          throw new Error('Vision + Décisionnel direct exige un modèle Ollama local compatible System One.');
        }
        const catalogue = settings.apiCompatible
          ? await discoverCompatibleModels(endpoint, settings.apiKey ?? '', fetchImpl, signal)
          : undefined;
        const detected = catalogue?.find(entry => entry.name === analysisModel);
        const supportsImages = detected?.decision !== false && (detected?.vision ?? isVisualDecisionModel(analysisModel));
        if (!supportsImages) {
          throw new Error(/^tev1(?::|$)/i.test(analysisModel)
            ? 'TEV1 n’accepte pas les images via /v1/systemone : choisissez Décisionnelle (Vision puis TEV1 sur texte), ou Clef-Flash pour Vision + Décisionnel direct.'
            : 'Ce modèle ne dispose pas du parcours image System One validé. Utilisez Clef-Flash (ou un D1/D3 compatible).');
        }
        if (!request.images?.length || request.transcription?.trim() || request.visionOnly
          || request.detectTeacherAnnotations || request.identifyStudent) {
          throw new Error('La décision sur image nécessite les pages originales seules, sans transcription ni annotations à détecter.');
        }
        if (request.subjectImages?.length && !request.subjectTranscription?.trim()) {
          throw new Error('Pour ce test, transcrivez le sujet de référence séparément avant la décision sur image.');
        }
      }
      const providerImage = (image: ImageInput) => settings.apiCompatible
        ? `data:${image.mimeType};base64,${image.base64}`
        : image.base64;
      if (!visionModel && !request.transcription && !directVisualDecision && !directGenerativeVision) throw new Error('Choisissez un modèle de lecture pour transcrire les images.');
      if (!analysisModel && !request.visionOnly) throw new Error('Choisissez un modèle d’analyse pour noter la transcription.');

      if (!request.question.trim()) throw new Error('La consigne de correction est vide.');
      if (!request.transcription && !request.images?.length) throw new Error('Ajoutez au moins une photo ou un PDF avant de lancer la correction.');

      // Prepare smaller image payloads only for LLM transport. Never mutate the
      // teacher's original copy, or the high-resolution pages kept for zoom/review.
      // This also covers legacy queued copies that contain unscaled PNG/JPEG pages.
      if (request.images?.length || request.subjectImages?.length || request.teacherAnnotationImages?.length || request.identityImage) {
        const cache = new WeakMap<ImageInput, ImageInput>();
        const prepareImage = async (image: ImageInput) => {
          const cached = cache.get(image);
          if (cached) return cached;
          const prepared = await resizeVisionImage(image, undefined, signal);
          cache.set(image, prepared);
          return prepared;
        };
        // Sequential decoding avoids opening ten full-resolution bitmaps at once on
        // memory-limited local machines; identity/copy references can share a result.
        const preparePages = async (pages: ImageInput[]): Promise<ImageInput[]> => {
          const prepared: ImageInput[] = [];
          for (const image of pages) prepared.push(await prepareImage(image));
          return prepared;
        };
        request = {
          ...request,
          ...(request.images ? { images: sharedParent || (!stablePrefix && chat?.responseId) ? [] : request.prepareDiagramPages ? await request.prepareDiagramPages() : await preparePages(request.images) } : {}),
          ...(request.subjectImages ? { subjectImages: await preparePages(request.subjectImages) } : {}),
          ...(request.teacherAnnotationImages ? { teacherAnnotationImages: await preparePages(request.teacherAnnotationImages) } : {}),
          ...(request.identityImage ? { identityImage: await prepareImage(request.identityImage) } : {}),
        };
      }

      const buildPrompt = (transcription?: string, subjectTranscription?: string) => buildFullGradingPrompt(request, transcription, subjectTranscription, settings.detailedJustifications);

      const diagnosticTracking = settings.diagnosticStrategy !== undefined || Boolean(onDiagnosticResult);
      let lastDiagnosticMetrics: Omit<DiagnosticModelResult, 'raw'> | null = null;
      const { rubricCriterionIds, rubricCriteriaForSchema, identitySchema, annotationSchema, criterionSchema, gradingSchema } = gradingSchemas(request);
      let lastGradingCall: GradingCallDiagnostic | undefined;
      let unverifiedInspection = false;
      const reportValidation = (valid: boolean, cause?: unknown, gradingCall = lastGradingCall) => {
        if (gradingCall?.validation !== 'pending') return;
        if (!valid) {
          const message = cause instanceof Error ? cause.message : '';
          gradingCall.failure = gradingCall.syntax === 'invalid' ? 'syntax'
            : message.includes('[diagram-output:invalid-points]') ? 'rubric'
            : cause instanceof TypeError || cause instanceof ReferenceError || cause instanceof RangeError ? 'engine' : 'structure';
        }
        gradingCall.validation = valid ? 'valid' : !directGenerativeVision && gradingCall.syntax !== 'invalid'
          || gradingCall.failure === 'rubric' ? 'invalid' : 'not-run';
        publishGradingDiagnostic({ type: 'call', call: { ...gradingCall } });
      };
      const validateGrading = <T,>(validate: () => T): T => {
        try {
          const value = validate();
          reportValidation(true);
          return value;
        } catch (cause) {
          reportValidation(false, cause);
          throw cause;
        }
      };
      const sendStream = createGradingStream({
        settings, request, fetchImpl, requestedModels, createProviderFetch, gradingOutputTokens,
        nativeDiagramTransport, endpoint, providerName, directGenerativeVision, sharedParent,
        stablePrefix, chat, stableConversation, sharedConversation, usesResponses, originalDiagramImages,
        diagnosticTracking, onDiagnosticResult, onProgress, signal,
      }, {
        call: value => { lastGradingCall = value; },
        metrics: value => { lastDiagnosticMetrics = value; },
        unverified: () => { unverifiedInspection = true; },
      });

      if (directGenerativeVision) {
        const hints = sharedParent ? '' : await (request.diagramImageHints?.() ?? arrowContext(request.images ?? [], request.pageNumbers, signal));
        // Experimental scientific-diagram route. No OCR, no implicit switch
        // to another model. A single full-rubric request may be retried once
        // for invalid JSON, just as in the classic grading path.
        onStage?.('grading');
        onProgress?.({ type: 'phase', phase: 'grading' });
        if (rubricCriteriaForSchema.length) {
          const schema = directDiagramSchema(rubricCriteriaForSchema);
          const hasFacts = rubricCriteriaForSchema.some(c => getRubricSubcriteria(c).some(sub => sub.diagramFacts?.length));
          let repairReason: string | undefined;
          const directThinking = analysisThink;
          let directGenerationBudget = gradingOutputTokens ?? directDiagramGenerationTokenLimit(rubricCriteriaForSchema, Boolean(directThinking));
          // Leave enough room for the image/rubric prompt AND the longer JSON
          // response; increasing num_predict alone could exhaust num_ctx.
          // This applies only to direct scientific grading, not OCR.
          let retryingLength = false;
          let pointRepair: {
            originalRaw: string;
            issues: NonNullable<ReturnType<typeof findInvalidDiagramPoints>>;
          } | null = null;
          for (let attempt = 0; attempt < 2; attempt += 1) {
            const directContextBudget = Math.max(8_192, directGenerationBudget + 5_120);
            let doneReason: string | undefined;
            // Only invalid leaves can change; accepted point decisions remain immutable.
            const targeted = attempt === 1 ? pointRepair : null;
            const onlyOne = targeted?.issues.length === 1;
            const raw = await sendStream(analysisModel,
              (stablePrefix && hints ? hints.trimStart() + '\n\n' : '') + (targeted
                ? onlyOne
                  ? buildDirectDiagramPointRepairPrompt(request, targeted.issues[0]!, Boolean(stablePrefix))
                  : buildDirectDiagramPointsRepairPrompt(request, targeted.issues, Boolean(stablePrefix))
                : buildDirectDiagramPrompt(request, repairReason, rubricCriteriaForSchema, Boolean(stablePrefix), settings.detailedJustifications)) + (stablePrefix ? '' : hints),
              (request.images ?? []).map(providerImage), onChunk,
              targeted
                ? onlyOne
                  ? directDiagramPointRepairSchema(targeted.issues[0]!.maximum)
                  : directDiagramPointsRepairSchema(targeted.issues)
                : schema,
              directThinking,
              { kind: 'model', stage: 'analysis',
                contextTokenLimit: directContextBudget,
                generationTokenLimit: directGenerationBudget,
                promptId: stablePrefix
                  ? targeted || repairReason ? 'diagram.direct-stable-prefix-repair' : hasFacts ? 'diagram.fact-stable-prefix-grading' : 'diagram.direct-stable-prefix-grading'
                  : hasFacts ? 'diagram.fact-grading' : attempt === 0 || retryingLength ? 'diagram.direct-grading' : 'diagram.direct-repair',
                generationRetry: retryingLength,
                repairDiagramOutput: targeted ? 'points' : attempt > 0 ? 'full' : undefined,
                allowTruncated: true, onDoneReason: reason => { doneReason = reason; },
                intent: retryingLength ? 'Reprendre la correction du schéma avec une limite de sortie accrue' : attempt === 0 ? 'Évaluer les attendus du schéma' : 'Réparer uniquement les notes invalides du schéma' });
            // Restart from the original images and rubric. Never score truncated JSON.
            if (doneReason === 'length') {
              if (attempt === 0 && !gradingOutputTokens && request.retryDiagramGenerationLimit && !signal?.aborted) {
                directGenerationBudget *= 2;
                retryingLength = true;
                continue;
              }
              throw new GradingResponseFailure('generation', `Limite de génération atteinte pour le schéma (done_reason=length, num_predict=${directGenerationBudget}, num_ctx=${directContextBudget}) [diagram-output:generation-limit]. Aucune note n’a été attribuée : désactivez Think ou essayez un modèle qui produit des justifications plus concises.`);
            }
            try {
              const validated = validateGrading(() => {
                const parsed = targeted
                  ? onlyOne
                    ? applyDirectDiagramPointRepair(targeted.originalRaw, raw, targeted.issues[0]!, rubricCriteriaForSchema)
                    : applyDirectDiagramPointsRepair(targeted.originalRaw, raw, targeted.issues, rubricCriteriaForSchema)
                  : parseDirectDiagramOutput(raw, rubricCriteriaForSchema);
                return unverifiedInspection ? holdUncertainGlobalDiagramGrade(parsed, rubricCriteriaForSchema) : parsed;
              });
              if (hasFacts && !targeted && request.reviewDiagramFacts !== false) {
                const review = createDiagramFactReview(raw, rubricCriteriaForSchema);
                if (review) try {
                  const checked = await sendStream(analysisModel, review.prompt,
                    (request.images ?? []).map(providerImage), undefined, review.schema, directThinking,
                    { kind: 'model', stage: 'analysis', promptId: 'diagram.fact-review', intent: 'Vérifier les attendus élémentaires incertains' });
                  signal?.throwIfAborted();
                  return validateGrading(() => {
                    const reviewed = parseDirectDiagramOutput(review.apply(checked), rubricCriteriaForSchema);
                    return unverifiedInspection ? holdUncertainGlobalDiagramGrade(reviewed, rubricCriteriaForSchema) : reviewed;
                  });
                } catch (cause) {
                  signal?.throwIfAborted();
                  if (cause instanceof SharedResponsesContextLost) throw cause;
                }
              }
              return validated;
            } catch (cause) {
              if (signal?.aborted || cause instanceof SharedResponsesContextLost) throw cause;
              const reason = cause instanceof Error ? cause.message : 'Sortie schéma invalide.';
              if (lastGradingCall?.failure === 'engine') throw new GradingResponseFailure('engine', reason, cause);
              if (attempt === 1) {
                const markers = pointRepair ? diagramInvalidPointMarkers(pointRepair.issues) : '';
                throw new GradingResponseFailure(lastGradingCall?.failure ?? 'structure',
                  `Évaluation du schéma inexploitable après la seconde tentative : ${reason}${markers ? ' ' + markers : ''}`, cause);
              }
              repairReason = reason;
              if (!hasFacts && reason.includes('[diagram-output:invalid-points]')) {
                const issues = findInvalidDiagramPoints(raw, rubricCriteriaForSchema);
                if (issues) pointRepair = { originalRaw: raw, issues };
              }
            }
          }
        }
        return sendGradingWithRepair(analysisModel, buildPrompt() + hints, (request.images ?? []).map(providerImage), onChunk,
          { kind: 'model', stage: 'analysis', intent: 'Noter le schéma directement depuis ses images' });
      }

      if (!rubricCriteriaForSchema.some(c => c.correctionContract) && !request.visionOnly && (settings.correctionMethod === undefined || settings.correctionMethod === 'generative') && !useTwoModels && !request.transcription && !request.subjectImages?.length && !request.subjectTranscription && !request.detectTeacherAnnotations && !request.identifyStudent) {
        // Compatibility mode for existing callers configured with one model.
        return sendGradingWithRepair(analysisModel, buildPrompt(), (request.images ?? []).map(providerImage), onChunk, { kind: 'model', stage: 'analysis' });
      }

      let subjectTranscription = request.subjectTranscription;
      const subjectImages = request.subjectImages ?? [];
      if (!subjectTranscription && subjectImages.length > 0) {
        onStage?.('reading');
        const subjectPages: string[] = [];
        for (const [index, image] of subjectImages.entries()) {
          const pageLabel = image.fileName || `sujet page ${index + 1}`;
          let subjectTruncated = false;
          const pageText = await sendStream(visionModel, buildSubjectReferencePrompt(pageLabel, request.referenceIncludesCorrection), [providerImage(image)], onChunk, false, false, {
            kind: 'vision', stage: 'reading', promptId: 'vision.subject-reference', intent: 'Lire et transcrire une page du sujet', context: `${pageLabel} · page ${index + 1}/${subjectImages.length}`, temperature: 0,
            generationTokenLimit: Math.min(2048, Math.max(128, Math.floor(settings.transcriptionTokenLimit ?? 2048))),
            stop: ['\n\n\n\n'], repeatPenalty: settings.transcriptionRepeatPenalty ?? 1.05,
            allowTruncated: true,
            onDoneReason: (reason) => { subjectTruncated = reason === 'length'; },
            onSuspiciousStop: () => { subjectTruncated = true; },
          });
          const subjectStopReached = /(?:\r?\n){4}$/.test(pageText);
          const cleanedSubjectText = cleanTranscription(pageText);
          subjectPages.push(`[ ${pageLabel} ]\n${cleanedSubjectText}${subjectTruncated || subjectStopReached ? ' [LECTURE DOUTEUSE : transcription possiblement interrompue par une longue zone blanche ou la limite de génération]' : ''}`);
        }
        subjectTranscription = subjectPages.join('\n\n');
        onTranscription?.(subjectTranscription, 'subject');
      }

      if (request.subjectOnly) {
        if (!subjectTranscription?.trim()) throw new Error('La transcription du sujet est vide : aucune correction ne peut en dépendre.');
        return subjectTranscription;
      }

      let transcription = request.transcription;
      const annotationImages = request.teacherAnnotationImages ?? request.images ?? [];
      const detectedTeacherAnnotations: Array<{ page: number; annotations: ReturnType<typeof parseTeacherAnnotationDetection>['annotations'] }> = [];
      const pageTranscriptions: Array<{ pageLabel: string; pageText: string; doubtfulMarker: string }> = [];
      if (request.identifyStudent && !transcription && (request.identityImage ?? request.images?.[0])) {
        onStage?.('reading');
        try {
          const headerImage = await cropStudentIdentityHeader((request.identityImage ?? request.images?.[0])!);
          let identityResponse: string;
          try {
            identityResponse = await sendStream(
              visionModel,
              buildStudentIdentityPrompt(),
              [providerImage(headerImage)],
              undefined,
              identitySchema,
              false,
              {
                kind: 'vision',
                stage: 'reading',
                purpose: 'student-identity',
                promptId: 'vision.student-identity',
                intent: 'Identifier l’étudiant',
                context: 'Première page · bande supérieure · en-tête gauche et droit',
                temperature: 0,
                generationTokenLimit: 256,
                allowTruncated: true,
              },
            );
            parseModelJson(identityResponse);
          } catch (cause) {
            const reason = cause instanceof Error ? cause.message : String(cause);
            if (signal?.aborted || !/JSON|réponse vide|message\.content vide|Réponse tronquée/i.test(reason)) throw cause;
            // Some smaller vision models stop without a final message under strict
            // schema decoding. Retry once on the *same cropped header* in JSON mode.
            identityResponse = await sendStream(
              visionModel,
              buildStudentIdentityFallbackPrompt(),
              [providerImage(headerImage)],
              undefined,
              true,
              false,
              {
                kind: 'vision',
                stage: 'reading',
                purpose: 'student-identity',
                promptId: 'vision.student-identity-fallback',
                intent: 'Réessayer l’identification de l’étudiant',
                context: 'Première page · en-tête recadré',
                temperature: 0,
                generationTokenLimit: 256,
                allowTruncated: true,
              },
            );
          }
          const identity = parseStudentIdentityResponse(identityResponse);
          if (identity) onTranscription?.(JSON.stringify(identity), 'identity');
          else onTranscription?.('Identification de l’étudiant non exploitable : les champs d’identité restent à confirmer.', 'warning');
        } catch (cause) {
          onTranscription?.(`Identification de l’étudiant non effectuée : ${cause instanceof Error ? cause.message : 'réponse invalide'}. La correction continue sans identité.`, 'warning');
        }
      }

      if (!transcription && !directVisualDecision) {
        onStage?.('reading');
        onProgress?.({ type: 'phase', phase: 'reading' });

        for (const [index, image] of (request.images ?? []).entries()) {
          onProgress?.({ type: 'page', pageIndex: request.pageNumbers?.[index] ?? index + 1, pageTotal: request.totalPageCount ?? request.images?.length ?? 0, status: 'started' });
          const pageLabel = image.fileName || `page ${index + 1}`;
          let transcriptionTruncated = false;
          const transcriptionLimit = Math.min(2048, Math.max(128, Math.floor(settings.transcriptionTokenLimit ?? 2048)));
          const pageTranscription = await sendStream(
            visionModel,
            buildTranscriptionPrompt(visionModel, settings.transcriptionPromptMode)
              + (rubricCriteriaForSchema.some(c => c.analysisMode === 'scientific-diagram')
                ? '\n' + SCIENTIFIC_DIAGRAM_MAIN_TITLE_RULE + '\nLors de la transcription, indique la position relative du titre principal (au-dessus/sous l’ensemble) et des noms de phases sous leurs cellules uniquement si visible ; ne déduis aucune position non observée.' : '')
              + (rubricCriteriaForSchema.some(c => c.correctionContract?.question)
              ? '\nSi un numéro de question est clairement visible, conserve-le sur une ligne « Question N ». Sépare l’énoncé imprimé de la réponse manuscrite par « Réponse : ». Ne crée aucun numéro ni réponse absents. Une suite de réponse sur une autre page reste une suite : ne répète pas les repères si aucun nouveau numéro n’est visible.' : ''),
            [providerImage(image)],
            undefined,
            false,
            false,
            {
              kind: 'vision', stage: 'reading', promptId: 'vision.copy-transcription', intent: 'Lire et transcrire une page de copie', context: `${pageLabel} · page ${request.pageNumbers?.[index] ?? index + 1}/${request.totalPageCount ?? request.images?.length ?? 0}`, pageIndex: request.pageNumbers?.[index] ?? index + 1, temperature: 0,
              generationTokenLimit: transcriptionLimit,
              stop: ['\n\n\n\n'],
              repeatPenalty: settings.transcriptionRepeatPenalty ?? 1.05,
              allowTruncated: true,
              onDoneReason: (reason) => { transcriptionTruncated = reason === 'length'; },
              onSuspiciousStop: () => { transcriptionTruncated = true; },
            },
          );
          if (/(?:\r?\n){4}$/.test(pageTranscription)) transcriptionTruncated = true;
          const pageText = cleanTranscription(pageTranscription);
          if (!pageText) throw new Error(`Aucun texte n’a pu être lu sur ${pageLabel}.`);
          const doubtfulMarker = transcriptionTruncated ? ' [LECTURE DOUTEUSE : transcription possiblement interrompue par une longue zone blanche ou la limite de génération]' : '';
          pageTranscriptions.push({ pageLabel, pageText, doubtfulMarker });
          onProgress?.({ type: 'page', pageIndex: request.pageNumbers?.[index] ?? index + 1, pageTotal: request.totalPageCount ?? request.images?.length ?? 0, status: transcriptionTruncated ? 'doubtful' : 'completed' });
        }
        transcription = pageTranscriptions.map(({ pageLabel, pageText, doubtfulMarker }) => [`[ ${pageLabel} ]`, pageText + doubtfulMarker].join('\n')).join('\n\n');
      }

      if (request.detectTeacherAnnotations && !request.visionOnly && !request.transcription) {
        const dedicatedOcr = settings.transcriptionPromptMode === 'ocr'
          || (settings.transcriptionPromptMode !== 'general' && /(?:glm[-_]?ocr|ocr[-_]?model|paddleocr|dots[-_]?ocr)/i.test(visionModel));
        if (dedicatedOcr) {
          const warning = 'Détection des annotations non effectuée : le modèle de lecture OCR dédié ne sait pas identifier les annotations du professeur. Elles n’ont pas été retirées ; aucune note ne peut être calculée sur cette copie.';
          onTranscription?.(warning, 'warning');
          throw new Error(warning);
        }
        for (const [index, image] of annotationImages.entries()) {
          const pageNumber = request.teacherAnnotationPageNumbers?.[index] ?? index + 1;
          const originalPageText = pageTranscriptions[index]?.pageText ?? '';
          let annotationResponse: string;
          try {
            annotationResponse = await sendStream(visionModel, buildTeacherAnnotationPrompt(originalPageText), [providerImage(image)], undefined, annotationSchema, false, {
              kind: 'vision', stage: 'reading', promptId: 'vision.teacher-annotations', temperature: 0, generationTokenLimit: 2048,
            });
          } catch (cause) {
            const detail = cause instanceof Error ? cause.message : 'erreur inconnue du modèle de lecture';
            const warning = `Détection des annotations non effectuée sur la page ${pageNumber} : elles n'ont pas été retirées. ${detail}`;
            onTranscription?.(warning, 'warning');
            // Fail closed: teacher markings must never be graded as student evidence.
            throw new Error(warning);
          }
          let detection = parseTeacherAnnotationDetection(annotationResponse);
          if (!detection.studentTranscription) {
            const repairPrompt = buildTeacherAnnotationRepairPrompt(originalPageText, annotationResponse);
            try {
              const repaired = await sendStream(visionModel, repairPrompt, [providerImage(image)], undefined, annotationSchema, false, { kind: 'vision', stage: 'reading', promptId: 'vision.teacher-annotations-repair', temperature: 0, generationTokenLimit: 1024, allowTruncated: true, intent: 'Réparer la détection des annotations', context: 'Page ' + pageNumber });
              detection = parseTeacherAnnotationDetection(repaired);
            } catch (repairCause) {
              const warning = `Détection des annotations non exploitable sur la page ${pageNumber} : ${repairCause instanceof Error ? repairCause.message : 'réponse invalide'}. La transcription initiale est conservée uniquement pour vérification ; la correction est interrompue.`;
              onTranscription?.(warning, 'warning');
              throw new Error(warning);
            }
          }
          if (detection.invalidAnnotationCount > 0) {
            onTranscription?.(`Page ${pageNumber} : ${detection.invalidAnnotationCount} annotation(s) au format invalide ont été ignorées ; les autres annotations restent vérifiables.`, 'warning');
          }
          if (!detection.studentTranscription) {
            const warning = `Détection des annotations non exploitable sur la page ${pageNumber} : la transcription nettoyée est absente. La correction ne peut pas continuer sans transcription fiable.`;
            onTranscription?.(warning, 'warning');
            // No grading is safe with an unverified teacher-marking removal.
            throw new Error(warning);
          }
          if (!isDeletionOnlyTranscription(originalPageText, detection.studentTranscription)) {
            const warning = `Transcription nettoyée rejetée sur la page ${pageNumber} : le modèle a ajouté, reformulé ou réordonné du texte. Les annotations n'ont pas été retirées ; aucune note ne peut être calculée.`;
            onTranscription?.(warning, 'warning');
            throw new Error(warning);
          }
          const retainedProfessorText = detection.annotations.filter((annotation) =>
            annotation.text.trim().length > 0
            && annotation.confidence === 'high'
            && originalPageText.includes(annotation.text)
            && detection.studentTranscription!.includes(annotation.text));
          if (retainedProfessorText.length > 0) {
            const warning = `Une annotation détectée n’a pas été retirée de la transcription de la page ${pageNumber}. Aucune note ne peut être calculée tant que le texte du professeur subsiste.`;
            onTranscription?.(warning, 'warning');
            throw new Error(warning);
          }
          if (detection.annotations.length) detectedTeacherAnnotations.push({ page: pageNumber, annotations: detection.annotations });
          if (pageTranscriptions[index]) pageTranscriptions[index].pageText = detection.studentTranscription;
          const uncertainAnnotations = detection.annotations.filter((annotation) => annotation.confidence !== 'high');
          if (uncertainAnnotations.length > 0) {
            onTranscription?.(formatTeacherAnnotations(uncertainAnnotations), 'annotations');
            if (!onTeacherAnnotationReview) {
              const warning = `La page ${pageNumber} contient ${uncertainAnnotations.length} annotation(s) de confiance moyenne ou faible. Une confirmation de l’enseignant est nécessaire avant toute notation.`;
              onTranscription?.(warning, 'warning');
              throw new Error(warning);
            }
            const candidates: TeacherAnnotationReviewCandidate[] = uncertainAnnotations.map((annotation, candidateIndex) => ({
              ...annotation,
              id: `page-${pageNumber}-annotation-${candidateIndex + 1}`,
              page: pageNumber,
            }));
            const decisions = await onTeacherAnnotationReview(candidates);
            const confirmedIds = new Set(decisions.filter((decision) => decision.confirmed).map((decision) => decision.id));
            for (const candidate of candidates) {
              if (!confirmedIds.has(candidate.id)) continue;
              const currentText = pageTranscriptions[index]?.pageText ?? detection.studentTranscription;
              const cleanedText = removeConfirmedTeacherAnnotation(currentText, candidate.text);
              if (cleanedText === currentText || !isDeletionOnlyTranscription(currentText, cleanedText)) {
                const warning = `L’annotation de la page ${pageNumber} ne peut pas être retirée sans ambiguïté. Aucune note ne peut être calculée.`;
                onTranscription?.(warning, 'warning');
                throw new Error(warning);
              }
              if (pageTranscriptions[index]) pageTranscriptions[index].pageText = cleanedText;
            }
          }
        }
      }

      if (pageTranscriptions.length > 0) {
        transcription = pageTranscriptions.map(({ pageLabel, pageText, doubtfulMarker }) => [
          `[ ${pageLabel} ]`, pageText + doubtfulMarker,
        ].join('\n')).join('\n\n');
        onTranscription?.(transcription, 'copy');
      }

      // A vision benchmark stops after transcription: it must not call the analysis model.
      // This keeps the two model roles independently measurable.
      if (request.visionOnly) return transcription ?? '';

      const teacherAnnotationsText = detectedTeacherAnnotations.length ? formatTeacherAnnotations(detectedTeacherAnnotations.flatMap((page) => page.annotations.map((annotation) => ({ ...annotation, location: `Page ${page.page} · ${annotation.location}` })))) : '';
      if (teacherAnnotationsText) onTranscription?.(teacherAnnotationsText, 'annotations');
      onStage?.('grading');
      onProgress?.({ type: 'phase', phase: 'grading' });
      const hasQuestionContracts = rubricCriteriaForSchema.some((criterion) => criterion.correctionContract);
      if (hasQuestionContracts && (directVisualDecision || (settings.diagnosticStrategy && settings.diagnosticStrategy !== 'single'))) {
        throw new Error('La variante B est disponible en analyse textuelle avec une seule configuration, sans comparaison interne ni décision visuelle directe.');
      }
      // Resolve ALL scopes before any grading request: no partial grade after a mapping failure.
      const scopedGroups = hasQuestionContracts
        ? questionGroups(rubricCriteriaForSchema, transcription ?? '', request.question) : undefined;
      const gradingPrompt = buildPrompt(transcription, subjectTranscription);
      if (settings.correctionMethod === 'decision' || settings.correctionMethod === 'visual-decision') {
        if (settings.diagnosticStrategy && settings.diagnosticStrategy !== 'single') {
          throw new Error('Le mode décisionnel ne prend pas encore en charge les stratégies de comparaison ou d’arbitrage.');
        }
        const parsedRubric = JSON.parse(request.rubric) as { criteria?: RubricCriterion[] };
        const criteria = parsedRubric.criteria ?? [];
        if (!criteria.length) throw new Error('Le mode décisionnel requiert un barème structuré avec au moins un critère.');
        const proposals: import('../../domain/grading.ts').CriterionProposal[] = [];
        // System One accepts multiple closed questions in one request. Reuse the
        // student's transcription ONCE, including on larger 20-point rubrics.
        for (const [index, criterion] of criteria.entries()) {
          onCriterionUpdate?.({ criterionId: criterion.id, index: index + 1, total: criteria.length, attempt: 1, status: 'started' });
          onProgress?.({ type: 'criterion', criterionIndex: index + 1, criterionTotal: criteria.length, status: 'started' });
        }
        try {
          const visualHints = directVisualDecision && criteria.some(c => c.analysisMode === 'scientific-diagram')
            ? await arrowContext(request.images ?? [], request.pageNumbers, signal) : '';
          for (const group of scopedGroups ?? [{ criteria, transcription: transcription ?? '', question: request.question }]) {
            if (signal?.aborted) throw new DOMException('Traitement arrêté', 'AbortError');
            const prepared = prepareSystemOneRubric({
              ...group,
              ...(subjectTranscription && !group.criteria.some(c => c.correctionContract?.question) ? { subjectTranscription } : {}),
              ...(directVisualDecision ? { visualEvidence: true, visualHints } : {}),
            });
            const result = await requestSystemOneDecision({
              endpoint: normalizedEndpoint(decisionConnection.endpoint), model: analysisModel, prepared, fetchImpl,
              lmStudio: decisionConnection.apiCompatible, apiKey: decisionConnection.apiKey,
              ...(directVisualDecision ? { images: request.images } : {}),
              ...(signal ? { signal } : {}), onDiagnosticResult,
            });
            const scored = scoreSystemOneRubric(group.transcription, prepared, result, directVisualDecision);
            scored.forEach((proposal) => {
              const index = criteria.findIndex((criterion) => criterion.id === proposal.criterionId);
              proposals.push(proposal);
              onCriterionUpdate?.({ criterionId: proposal.criterionId, index: index + 1, total: criteria.length, attempt: 1, status: 'completed', proposal });
              onProgress?.({ type: 'criterion', criterionIndex: index + 1, criterionTotal: criteria.length, status: 'completed' });
            });
          }
          proposals.sort((a, b) => criteria.findIndex(c => c.id === a.criterionId) - criteria.findIndex(c => c.id === b.criterionId));
        } catch (cause) {
          if (signal?.aborted) throw cause;
          const detail = cause instanceof Error ? cause.message : 'Réponse décisionnelle inexploitable.';
          criteria.forEach((criterion, index) => {
            if (proposals.some(proposal => proposal.criterionId === criterion.id)) return;
            onCriterionUpdate?.({ criterionId: criterion.id, index: index + 1, total: criteria.length, attempt: 1, status: 'failed', error: detail });
            onProgress?.({ type: 'criterion', criterionIndex: index + 1, criterionTotal: criteria.length, status: 'failed' });
          });
          throw new Error('Décision native indisponible : ' + detail);
        }
        return JSON.stringify({
          summary: directVisualDecision ? 'Décisions provisoires directement sur les photos, à vérifier par le professeur.' : 'Décisions structurées selon les attendus du barème.',
          criteria: proposals,
          questionsForTeacher: proposals.flatMap((item) => item.questionForTeacher ? [item.questionForTeacher] : []),
          finalScore: sumGradeScores(proposals.map((item) => item.points)),
        });
      }
      const strategy = settings.diagnosticStrategy ?? 'single';
      const arbitratorModel = settings.arbitratorModel?.trim() || analysisModel;
      async function sendGradingWithRepair(
        model: string,
        prompt: string,
        images: string[] | undefined,
        streamChunk: ((chunk: string) => void) | undefined,
        tracking: NonNullable<Parameters<typeof sendStream>[6]>,
      ): Promise<string> {
        const validateObject = (raw: string) => {
          const parsed = parseModelJson(raw);
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('La réponse de correction doit être un objet JSON.');
          // Syntactically valid but incomplete JSON (missing rubric IDs, evidence or
          // subcriteria) must also trigger the one targeted repair.
          if (rubricCriteriaForSchema.length > 0 && rubricCriteriaForSchema.length === rubricCriterionIds.length) {
            parseGradingProposal(raw, { title: 'Barème courant', criteria: rubricCriteriaForSchema });
          }
        };
        let doneReason: string | undefined;
        const trackCompletion = { ...tracking, allowTruncated: true, onDoneReason: (reason: string) => { doneReason = reason; } };
        const validateCompletedObject = (raw: string) => {
          if (doneReason === 'length') throw new Error('Limite de génération atteinte avant la fin de la correction.');
          validateObject(raw);
        };
        const raw = await sendStream(model, prompt, images, streamChunk, gradingSchema, analysisThink, { ...trackCompletion, promptId: 'grading.full' });
        try { validateGrading(() => validateCompletedObject(raw)); return raw; }
        catch (cause) {
          const reason = cause instanceof Error ? cause.message : 'JSON invalide';
          const repairPrompt = buildGradingRepairPrompt(prompt, raw, reason);
          doneReason = undefined;
          const repaired = await sendStream(model, repairPrompt, images, streamChunk, gradingSchema, analysisThink, { ...trackCompletion, promptId: 'grading.full-repair', intent: 'Réparer la réponse de correction' });
          try { validateGrading(() => validateCompletedObject(repaired)); return repaired; }
          catch (secondCause) {
            throw new Error('Réponse tronquée ou JSON invalide après une tentative de réparation : ' + (secondCause instanceof Error ? secondCause.message : 'format inexploitable'));
          }
        }
      }

      const runArbitration = async (firstResult: string, secondResult: string): Promise<string> => {
        const rubric = JSON.parse(request.rubric) as { title: string; criteria: Array<{ id: string; title: string; description: string; maxPoints: number }> };
        const firstProposal = parseGradingProposal(firstResult, rubric);
        const secondProposal = parseGradingProposal(secondResult, rubric);
        const resolution = resolveCloseDiagnosticCriteria(firstProposal, secondProposal, rubric);

        if (resolution.disputedCriterionIds.length === 0) {
          const automatic = {
            summary: 'Accord des deux évaluateurs ; aucune intervention du juge nécessaire.',
            criteria: resolution.automaticCriteria,
            questionsForTeacher: [],
            finalScore: Math.round(resolution.automaticCriteria.reduce((sum, criterion) => sum + criterion.points, 0) * 100) / 100,
          };
          const raw = JSON.stringify(automatic);
          onDiagnosticResult?.({ kind: 'arbitrator', stage: 'arbitration', model: arbitratorModel, raw, elapsedMs: 0 });
          return raw;
        }

        const disputedIds = new Set(resolution.disputedCriterionIds);
        const disputedRubric = {
          title: rubric.title,
          criteria: rubric.criteria.filter((criterion) => disputedIds.has(criterion.id)),
        };
        const selectCriteria = (result: { criteria: Array<{ criterionId: string; points: number; rationale: string; evidence: string; confidence: string | null; questionForTeacher?: string }> }) => ({
          criteria: result.criteria.filter((criterion) => disputedIds.has(criterion.criterionId)),
        });
        const arbitrationSchema = {
          type: 'object', additionalProperties: false, required: ['decisions'],
          properties: { decisions: { type: 'array', items: { type: 'object', additionalProperties: false,
            required: ['criterionId', 'selected', 'reason'],
            properties: { criterionId: { type: 'string', enum: resolution.disputedCriterionIds }, selected: { type: 'string', enum: ['avis1', 'avis2'] }, reason: { type: 'string' } },
          } } },
        };
        const arbitrationPrompt = buildArbitrationPrompt(disputedRubric, transcription ?? '', selectCriteria(firstProposal), selectCriteria(secondProposal));
        let doneReason: string | undefined;
        const tracking = { kind: 'arbitrator', stage: 'arbitration', deferResult: true, allowTruncated: true,
          onDoneReason: (reason: string) => { doneReason = reason; } } as const;
        const validateArbitration = (raw: string) => {
          if (doneReason === 'length') throw new Error('Limite de génération atteinte avant la fin de l’arbitrage.');
          return parseArbitrationDecisions(raw, resolution.disputedCriterionIds, firstProposal.criteria, secondProposal.criteria);
        };
        let raw = await sendStream(arbitratorModel, arbitrationPrompt, undefined, onChunk, arbitrationSchema, analysisThink, { ...tracking,
          promptId: 'grading.arbitration', intent: 'Arbitrer les désaccords entre modèles', context: 'Modèle ' + arbitratorModel + ' · ' + resolution.disputedCriterionIds.length + ' critère(s) litigieux' });
        let decisions;
        try { decisions = validateGrading(() => validateArbitration(raw)); }
        catch (cause) {
          const reason = cause instanceof Error ? cause.message : 'réponse invalide';
          const repairPrompt = buildArbitrationRepairPrompt(arbitrationPrompt, raw, reason);
          doneReason = undefined;
          raw = await sendStream(arbitratorModel, repairPrompt, undefined, onChunk, arbitrationSchema, analysisThink, { ...tracking,
            promptId: 'grading.arbitration-repair', intent: 'Réparer la réponse d’arbitrage', context: 'Réparation JSON' });
          decisions = validateGrading(() => validateArbitration(raw));
        }
        const judgedCriteria = resolution.disputedCriterionIds.map((criterionId) => {
          const decision = decisions.find((item) => item.criterionId === criterionId)!;
          const first = firstProposal.criteria.find((item) => item.criterionId === criterionId)!;
          const second = secondProposal.criteria.find((item) => item.criterionId === criterionId)!;
          const selected = decision.selected === 'avis1' ? first : second;
          return { ...selected, rationale: `Arbitrage : ${decision.reason} Note retenue depuis ${decision.selected}.` };
        });
        const mergedCriteria = [...resolution.automaticCriteria, ...judgedCriteria].sort(
          (a, b) => rubric.criteria.findIndex((criterion) => criterion.id === a.criterionId) - rubric.criteria.findIndex((criterion) => criterion.id === b.criterionId),
        );
        const merged = {
          summary: 'Correction fusionnée : accords/moyennes automatiques et décisions du juge sur les seuls critères litigieux.',
          criteria: mergedCriteria,
          questionsForTeacher: [],
          finalScore: Math.round(mergedCriteria.reduce((sum, criterion) => sum + criterion.points, 0) * 100) / 100,
        };
        const mergedRaw = JSON.stringify(merged);
        if (diagnosticTracking && lastDiagnosticMetrics?.stage === 'arbitration') {
          onDiagnosticResult?.({ ...lastDiagnosticMetrics, kind: 'arbitrator', stage: 'arbitration', model: arbitratorModel, raw });
        }
        return mergedRaw;
      };

      if (strategy === 'single' && diagnosticTracking && settings.criterionByCriterion !== true && !hasQuestionContracts) {
        // Whole-rubric mode remains available as a controlled baseline in diagnostics.
        return sendGradingWithRepair(analysisModel, gradingPrompt, undefined, onChunk, { kind: 'model', stage: 'analysis' });
      }

      if (strategy === 'single') {
        const parsedRubric = JSON.parse(request.rubric) as { title?: string; criteria?: RubricCriterion[] };
        const criteria = parsedRubric.criteria ?? [];
        // Legacy callers without structured criteria keep the original whole-rubric contract.
        if (criteria.length === 0) {
          return sendGradingWithRepair(analysisModel, gradingPrompt, undefined, onChunk, { kind: 'model', stage: 'analysis' });
        }

        const textExecution = settings.textCriteriaExecution;
        const level = criterionLevels.find(level => level === textExecution?.concurrency) ?? 1;
        const criteriaStartedAt = Date.now();
        const completed: Array<Record<string, unknown> | undefined> = Array(criteria.length).fill(undefined);
        const failed: Array<string | undefined> = Array(criteria.length).fill(undefined);
        const criterionDiagnosticMetrics: Array<Omit<DiagnosticModelResult, 'raw'>> = [];
        let textParent: SharedResponsesParent | undefined;
        let textParentUnavailable = false;
        // A text parent belongs to one run, one model and one private connection.
        // Contracted questions keep their own trimmed answer, never the full copy.
        if (textExecution?.sharedContext && supportsSharedResponsesContext(settings)
          && criteria.some(criterion => !criterion.correctionContract)) {
          const conversation: ZoomConversation = {};
          const deadline = AbortSignal.timeout(120_000);
          try {
            const response = await sendLmStudioZoomDiagramTurn(endpoint, settings.apiKey ?? '', conversation, {
              model: analysisModel, store: true, contextRole: 'parent', onRound: request.onResponsesRound,
              think: false, options: { num_predict: 16 }, omitReasoningParameter: settings.omitReasoningParameter,
              messages: [{ content: compactCriterionContext(gradingPrompt)
                + '\n\nConserve ces données pour la suite. Ne note rien et réponds seulement OK.' }],
            }, [], annotateNetworkRequest({
              signal: signal ? AbortSignal.any([signal, deadline]) : deadline, redirect: 'error', credentials: 'omit',
            }, 'Préparer le contexte mère · Biologie', analysisModel), fetchImpl, () => {}, undefined, false);
            if (!response.ok) throw new Error('Création du contexte mère · HTTP ' + response.status);
            const confirmation = await response.json() as OllamaChatResponse;
            signal?.throwIfAborted();
            if (confirmation.provider_status !== 'completed' || confirmation.message?.content?.trim() !== 'OK' || !conversation.responseId) {
              throw new Error('Contexte mère non confirmé par le serveur.');
            }
            textParent = { responseId: conversation.responseId, endpoint, model: analysisModel };
          } catch {
            signal?.throwIfAborted();
            textParentUnavailable = true;
          }
        }
        await runCriterionWorkers(criteria.length, level, signal, async (index) => {
          const criterion = criteria[index];
          const baseUpdate: Omit<CriterionAnalysisUpdate, 'status' | 'attempt' | 'proposal' | 'error'> = {
            criterionId: criterion.id,
            index: index + 1,
            total: criteria.length,
          };
          const scoped = scopedCriterionInput(criterion, transcription ?? '', request.question);
          const criterionContext = criterion.correctionContract
            ? buildFullGradingPrompt({ ...request, question: scoped.question, rubric: JSON.stringify({ title: parsedRubric.title, criteria: [criterion] }) }, scoped.transcription, criterion.correctionContract.question ? undefined : subjectTranscription, settings.detailedJustifications)
            : gradingPrompt;
          const criterionWithSubcriteria = { ...criterion, subcriteria: getRubricSubcriteria(criterion) };
          const expectedSubcriteria = getRubricSubcriteria(criterion);
          const currentCriterionSchema = {
            ...criterionSchema,
            required: expectedSubcriteria.length > 0 ? [...criterionSchema.required, 'subcriteria'] : criterionSchema.required,
            properties: {
              ...criterionSchema.properties,
              criterionId: { type: 'string', enum: [criterion.id] },
              points: { type: 'number', minimum: Math.min(0, criterion.maxPoints), maximum: Math.max(0, criterion.maxPoints) },
              ...(expectedSubcriteria.length > 0 ? { subcriteria: {
                type: 'array', minItems: expectedSubcriteria.length, maxItems: expectedSubcriteria.length,
                items: { anyOf: expectedSubcriteria.map((subcriterion) => ({
                  type: 'object', additionalProperties: false, required: ['subcriterionId', 'points', 'evidence', 'rationale'], properties: {
                    subcriterionId: { type: 'string', enum: [subcriterion.id] },
                    points: { type: 'number', minimum: 0, maximum: subcriterion.maxPoints }, evidence: { type: 'string' }, rationale: { type: 'string' },
                  },
                })) },
              } } : {}),
            },
          };

          let lastError = 'Échec inconnu.';
          let previousRaw = '';
          let succeeded = false;
          let attempts = 0;
          let callDiagnostic: GradingCallDiagnostic | undefined;
          const target = gradingTarget(request.gradingTarget!.correctionId, 'criterion', index + 1, criteria.length);
          let branchFallback = false;
          const budgetShape = { subcriteria: expectedSubcriteria.length, detailedJustifications: settings.detailedJustifications };
          const budgetFor = (error = '') => gradingOutputTokens ?? incrementalGenerationTokenLimit(analysisThink, error, budgetShape);
          for (let attempt = 1; attempt <= 2; attempt += 1) {
            signal?.throwIfAborted();
            attempts = attempt;
            callDiagnostic = undefined;
            onCriterionUpdate?.({ ...baseUpdate, status: attempt === 1 ? 'started' : 'retrying', attempt });
            onProgress?.({ type: 'criterion', criterionIndex: index + 1, criterionTotal: criteria.length, status: attempt === 1 ? 'started' : 'retrying' });
            try {
              const parent = criterion.correctionContract || branchFallback || textParentUnavailable ? undefined : textParent;
              const criterionPrompt = buildIncrementalCriterionPrompt(criterionContext, criterionWithSubcriteria, settings.detailedJustifications, Boolean(parent));
              const generationLimitRetry = attempt > 1 && isIncrementalGenerationLimitError(lastError);
              const raw = await sendStream(
                analysisModel,
                attempt === 1 || generationLimitRetry || branchFallback ? criterionPrompt : buildIncrementalGradingRepairPrompt(criterionPrompt, previousRaw, lastError),
                undefined,
                onChunk,
                currentCriterionSchema,
                analysisThink,
                { kind: 'model', stage: 'analysis', target, attempt, textParent: parent,
                  onCallDiagnostic: call => { callDiagnostic = call; },
                  onMetrics: metrics => { criterionDiagnosticMetrics.push(metrics); },
                  promptId: attempt === 1 || generationLimitRetry || branchFallback ? 'grading.incremental' : 'grading.incremental-repair',
                  generationTokenLimit: budgetFor(attempt > 1 ? lastError : ''),
                  generationRetry: generationLimitRetry,
                  deferResult: diagnosticTracking,
                  intent: `Analyser le critère ${criterion.title}${(textParentUnavailable || branchFallback) && !criterion.correctionContract ? ' · sans contexte mère' : ''}`,
                  context: `critère ${index + 1}/${criteria.length} · ${request.images?.map((image) => image.fileName).filter(Boolean).join(', ') || 'copie'}` },
              );
              previousRaw = raw;
              let parsed: unknown;
              try { parsed = parseModelJson(raw); }
              catch (cause) { throw new Error(cause instanceof Error ? cause.message : 'Réponse JSON invalide ou tronquée pour ce critère.'); }
              const candidate = typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
              const candidateId = candidate?.criterionId ?? candidate?.idCritere;
              const candidatePoints = candidate?.points ?? candidate?.note;
              if (!candidate || candidateId !== criterion.id || typeof candidatePoints !== 'number') {
                throw new Error('La réponse JSON ne contient pas une proposition valide pour le critère demandé.');
              }
              const reconciled = reconcileIncrementalScore(criterion, candidate);
              const { points, subcriteria: subcriteriaProposal } = reconciled;
              const parentEvidence = typeof (candidate.evidence ?? candidate.preuve) === 'string'
                ? String(candidate.evidence ?? candidate.preuve).trim() : '';
              // The parent score is the sum of already validated subcriteria.
              const evidence = parentEvidence || reconciled.creditedEvidence;
              if (!evidence) throw new Error('Preuve manquante pour le critère : impossible de justifier une note sans preuve.');
              const rawConfidence = candidate.confidence ?? candidate.confiance;
              const confidence: 'low' | 'medium' | 'high' = rawConfidence === 'high' || rawConfidence === 'medium' || rawConfidence === 'low'
                ? rawConfidence : 'low';
              const proposal = {
                criterionId: criterion.id,
                points: normalizeGradeScore(points),
                confidence: reconciled.adjusted ? 'low' as const : confidence,
                rationale: [typeof (candidate.rationale ?? candidate.justification) === 'string' ? String(candidate.rationale ?? candidate.justification).trim() : '', ...(reconciled.adjusted ? ['Total et/ou notes négatives hors barème réconciliés avec les sous-critères définis par l’enseignant.'] : [])].filter(Boolean).join(' '),
                evidence,
                ...(subcriteriaProposal ? { subcriteria: subcriteriaProposal } : {}),
                ...(typeof (candidate.annotationSuggestion ?? candidate.commentaire) === 'string' && String(candidate.annotationSuggestion ?? candidate.commentaire).trim() ? { annotationSuggestion: String(candidate.annotationSuggestion ?? candidate.commentaire).trim() } : {}),
                ...(typeof candidate.pageNumber === 'number' && Number.isInteger(candidate.pageNumber) && candidate.pageNumber >= 1 ? { pageNumber: candidate.pageNumber } : {}),
                ...(typeof candidate.questionForTeacher === 'string' && candidate.questionForTeacher.trim() ? { questionForTeacher: candidate.questionForTeacher.trim() } : {}),
              };
              completed[index] = proposal;
              if (callDiagnostic) reportValidation(true, undefined, callDiagnostic);
              onCriterionUpdate?.({ ...baseUpdate, status: 'completed', attempt, proposal });
              onProgress?.({ type: 'criterion', criterionIndex: index + 1, criterionTotal: criteria.length, status: 'completed' });
              succeeded = true;
              break;
            } catch (cause) {
              if (callDiagnostic) reportValidation(false, cause, callDiagnostic);
              signal?.throwIfAborted();
              lastError = cause instanceof Error ? cause.message : 'Échec de l’analyse du critère.';
              if (cause instanceof SharedResponsesContextLost && attempt === 1 && textExecution?.sharedContext) {
                branchFallback = textParentUnavailable = true;
                continue;
              }
              const retryable = /Preuve manquante|JSON invalide|JSON tronquée|réponse JSON|proposition valide|en dehors du barème|limite de génération|done_reason=length|réponse vide|tronqué|incomplet|somme des sous-critères|sous-critère manquant|évaluation invalide pour le sous-critère|preuve manquante pour le sous-critère|ne contient pas tous les sous-critères/i.test(lastError);
              if (attempt === 1 && retryable && (!isIncrementalGenerationLimitError(lastError) || budgetFor(lastError) > budgetFor())) continue;
              break;
            }
          }
          publishGradingDiagnostic({ type: 'result', target, attempts,
            result: signal?.aborted ? 'cancelled' : succeeded ? 'validated' : 'failed' });
          if (!succeeded) {
            failed[index] = isIncrementalGenerationLimitError(lastError)
              ? `${criterion.title} : limite de génération atteinte` : criterion.title;
            onCriterionUpdate?.({ ...baseUpdate, status: 'failed', attempt: attempts, error: lastError });
            onProgress?.({ type: 'criterion', criterionIndex: index + 1, criterionTotal: criteria.length, status: 'failed' });
          }
        });

        const failures = failed.filter(Boolean);
        if (failures.length > 0) {
          throw new Error(`Analyse incomplète : ${failures.length} critère(s) restent à vérifier (${failures.join(', ')}). Les autres propositions ont été conservées.`);
        }
        const successful = completed.filter((item): item is Record<string, unknown> => item !== undefined);
        const fullProposal = {
          summary: 'Proposition de correction progressive ; vérification enseignante requise.',
          criteria: successful,
          questionsForTeacher: successful.flatMap((item) => typeof item.questionForTeacher === 'string' ? [item.questionForTeacher] : []),
          finalScore: sumGradeScores(successful.map((item) => Number(item.points))),
        };
        const fullProposalRaw = JSON.stringify(fullProposal);
        if (diagnosticTracking && criterionDiagnosticMetrics.length > 0) {
          const sumMetric = (key: 'promptTokens' | 'generatedTokens' | 'totalTokens' | 'promptEvaluationMs' | 'generationMs' | 'loadMs') => {
            const values = criterionDiagnosticMetrics.map((item) => item[key]).filter((value): value is number => value !== undefined);
            return values.length ? values.reduce((sum, value) => sum + value, 0) : undefined;
          };
          const firstMetric = criterionDiagnosticMetrics[0];
          const generationMs = sumMetric('generationMs');
          const generatedTokens = sumMetric('generatedTokens');
          onDiagnosticResult?.({
            ...firstMetric,
            requestPrompt: `Analyse ${level > 1 ? 'en parallèle (×' + level + ' max.)' : 'séquentielle'} : ${criterionDiagnosticMetrics.length} appel(s), un par critère du barème.`,
            elapsedMs: level > 1 ? Date.now() - criteriaStartedAt : criterionDiagnosticMetrics.reduce((sum, item) => sum + item.elapsedMs, 0),
            promptTokens: sumMetric('promptTokens'),
            generatedTokens,
            totalTokens: sumMetric('totalTokens'),
            promptEvaluationMs: sumMetric('promptEvaluationMs'),
            generationMs,
            loadMs: sumMetric('loadMs'),
            tokensPerSecond: generationMs && generatedTokens !== undefined ? generatedTokens / (generationMs / 1000) : undefined,
            doneReason: criterionDiagnosticMetrics.some((item) => item.doneReason === 'length') ? 'length' : firstMetric.doneReason,
            thinkingPresent: criterionDiagnosticMetrics.some((item) => item.thinkingPresent),
            generationTokenLimit: Math.max(...criterionDiagnosticMetrics.map((item) => item.generationTokenLimit ?? 0)),
            requestCount: criterionDiagnosticMetrics.length,
            raw: fullProposalRaw,
          });
        }
        return fullProposalRaw;
      }
      if (strategy === 'arbitrate-only') {
        const firstResult = settings.diagnosticFirstResult?.trim() || '';
        const secondResult = settings.diagnosticSecondResult?.trim() || '';
        if (!firstResult || !secondResult) throw new Error('Les deux avis initiaux sont nécessaires pour relancer uniquement l’arbitrage.');
        return runArbitration(firstResult, secondResult);
      }

      const secondModel = settings.secondAnalysisModel?.trim() || '';
      if (!secondModel) throw new Error('Choisissez un second modèle d’analyse pour le diagnostic multi-modèles.');
      if (secondModel === analysisModel) throw new Error('Choisissez deux modèles d’analyse distincts pour comparer des avis indépendants.');

      const runIndependentAnalysis = async (model: string): Promise<string> => {
        const raw = await sendGradingWithRepair(model, gradingPrompt, undefined, undefined, { kind: 'model', stage: 'analysis' });
        return raw;
      };
      const firstResult = await runIndependentAnalysis(analysisModel);
      const secondResult = await runIndependentAnalysis(secondModel);
      if (strategy === 'compare') return firstResult;
      return runArbitration(firstResult, secondResult);
    },
  };
  return {
    ...provider,
    async generate(request, ...args) {
      if (request.gradingTarget) return provider.generate(request, ...args);
      const target = gradingTarget(crypto.randomUUID(), 'copy');
      const signal = args[7];
      try {
        const result = await provider.generate({ ...request, gradingTarget: target }, ...args);
        publishGradingDiagnostic({ type: 'result', target, result: 'validated', attempts: 1 });
        return result;
      } catch (cause) {
        publishGradingDiagnostic({ type: 'result', target, result: signal?.aborted ? 'cancelled' : 'failed', attempts: 1 });
        throw cause;
      }
    },
  };
}
