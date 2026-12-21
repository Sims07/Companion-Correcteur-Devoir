import { arbitrateGrades } from './arbitrateGrades.ts';
import { createGradingRepair } from './createGradingRepair.ts';
import { gradeDirectImage } from './gradeDirectImage.ts';
import { readSubmission } from './readSubmission.ts';
import { gradeDecisions } from './gradeDecisions.ts';
import { gradeCriteria } from './gradeCriteria.ts';
import { supportsSharedResponsesContext } from '../../../shared/domain/sharedResponsesContext.ts';
import { gradingTarget, publishGradingDiagnostic, type GradingCallDiagnostic } from '../../../shared/ports/gradingDiagnostics.ts';
import { discoverCompatibleModels } from '../../../shared/adapters/ai/compatibleModelDiscovery.ts';
import { aiTransport, supportsLocalSystemOne } from '../../../shared/domain/lmStudioTransport.ts';
import { arrowContext } from '../../../shared/adapters/image/arrowContext.ts';
import { questionGroups } from '../../domain/questionContract.ts';
import { MODEL_READINESS_PROBE_PROMPT } from '../../../shared/adapters/ai/prompts/modelProbePrompt.ts';
import { buildFullGradingPrompt } from './prompts/fullGradingPrompt.ts';
import { directDiagramPrefix } from './prompts/directDiagramPrompt.ts';
import { prepareVisionPages, resizeVisionImage } from '../../../shared/adapters/image/resizeVisionImage.ts';
import { buildTranscriptionPrompt, buildStudentIdentityPrompt, buildTeacherAnnotationPrompt } from './prompts/visionPrompts.ts';
import { requireCorrectionMethodAvailable } from '../../../shared/domain/correctionMethod.ts';
import { isVisualDecisionModel } from '../../domain/systemOneDecision.ts';
import type { CriterionAnalysisUpdate, DiagnosticModelResult, GradingProgressEvent, GradingProvider, GradingRequest, ImageInput, GradingModelSettings } from '../../ports/aiProvider.ts';
import { sendLmStudioDiagramTurn } from '../../../shared/adapters/ai/lmStudioDiagramChat.ts';
import { sendLmStudioZoomDiagramTurn, type ZoomConversation } from '../../../shared/adapters/ai/lmStudioDiagramZoom.ts';
import { currentFetch } from '../../../shared/adapters/ai/currentFetch.ts';
import { annotateNetworkRequest } from '../../../shared/ports/networkRequestMetadata.ts';
import { type TeacherAnnotationReviewCandidate, type TeacherAnnotationReviewDecision } from '../../domain/teacherAnnotations.ts';
import { readGenerationStream } from './generationStream.ts';
import { normalizedEndpoint } from './modelReadiness.ts';
import { gradingSchemas } from './gradingSchemas.ts';
import { createGradingStream } from './gradingStream.ts';

export { checkModelReady } from './modelReadiness.ts';
export { readGenerationStream } from './generationStream.ts';
export { importRubricImageWithAi } from './rubricImportTransport.ts';
export { buildTranscriptionPrompt, buildStudentIdentityPrompt, buildTeacherAnnotationPrompt };

export function createGradingProvider(
  settings: GradingModelSettings,
  fetchImpl: typeof fetch = currentFetch,
): GradingProvider {
  if (settings.apiCompatible === false) throw new Error('Choisissez une connexion LM Studio ou une API compatible dans les réglages IA.');
  // A saved OFF always wins over a previously chosen effort level.
  const gradingOutputTokens = settings.gradingOutputTokens;
  const analysisThink = settings.thinking ? (settings.thinkingLevel ?? true) : false;
  const diagramTransport = aiTransport(settings.endpoint);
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
          await readGenerationStream(response);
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
    id: 'openai-compatible',
    async prepareDiagramContext(images, signal) {
      const endpoint = normalizedEndpoint(settings.endpoint);
      const transport = aiTransport(endpoint);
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
      const providerName = 'API compatible OpenAI';
      const visionOnly = request.visionOnly === true;
      const directVisualDecision = !visionOnly && (request.directVisualDecision === true || settings.correctionMethod === 'visual-decision');
      const decisionConnection = !directVisualDecision && settings.decisionConnection ? settings.decisionConnection : settings;
      const directGenerativeVision = !visionOnly && request.directGenerativeVision === true;
      const transport = aiTransport(endpoint);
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
        throw new Error('La correction décisionnelle requiert l’API /v1/systemone sur une adresse locale LM Studio (Chat natif ou Responses) ; aucune conversion en appel Chat n’est effectuée.');
      }
      if (directGenerativeVision && (settings.correctionMethod !== 'generative' || directVisualDecision || !request.images?.length || hasTranscription || request.detectTeacherAnnotations || request.identifyStudent)) {
        throw new Error('Le test génératif direct exige une configuration générative, des images et aucune transcription préalable.');
      }
      if (directVisualDecision) {
        if (!['decision', 'visual-decision'].includes(settings.correctionMethod ?? '') || !supportsLocalSystemOne(settings)) {
          throw new Error('Vision + Décisionnel direct exige un modèle local compatible System One.');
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
      const providerImage = (image: ImageInput) => `data:${image.mimeType};base64,${image.base64}`;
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
        settings, request, fetchImpl, gradingOutputTokens,
        nativeDiagramTransport, endpoint, providerName, directGenerativeVision, sharedParent,
        stablePrefix, chat, stableConversation, sharedConversation, usesResponses, originalDiagramImages,
        diagnosticTracking, onDiagnosticResult, onProgress, signal,
      }, {
        call: value => { lastGradingCall = value; },
        metrics: value => { lastDiagnosticMetrics = value; },
        unverified: () => { unverifiedInspection = true; },
      });

      const sendGradingWithRepair = createGradingRepair({
        sendStream, rubricCriteriaForSchema, rubricCriterionIds, gradingSchema, analysisThink,
        validateGrading,
      });
      if (directGenerativeVision) {
        const inspection = {
          get unverified() { return unverifiedInspection; },
          get call() { return lastGradingCall; },
        };
        return gradeDirectImage({
          sharedParent, request, signal, onStage, onProgress, rubricCriteriaForSchema, analysisThink,
          gradingOutputTokens, sendStream, analysisModel, stablePrefix, settings, providerImage, onChunk,
          validateGrading, inspection, sendGradingWithRepair, buildPrompt,
        });
      }

      if (!rubricCriteriaForSchema.some(c => c.correctionContract) && !request.visionOnly && (settings.correctionMethod === undefined || settings.correctionMethod === 'generative') && !useTwoModels && !request.transcription && !request.subjectImages?.length && !request.subjectTranscription && !request.detectTeacherAnnotations && !request.identifyStudent) {
        // Compatibility mode for existing callers configured with one model.
        return sendGradingWithRepair(analysisModel, buildPrompt(), (request.images ?? []).map(providerImage), onChunk, { kind: 'model', stage: 'analysis' });
      }

      const reading = await readSubmission({
        request, onStage, sendStream, visionModel, providerImage, onChunk, settings, onTranscription,
        identitySchema, signal, directVisualDecision, onProgress, rubricCriteriaForSchema, annotationSchema,
        onTeacherAnnotationReview,
      });
      if (reading.result !== undefined) return reading.result;
      const { transcription, subjectTranscription } = reading;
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
        return gradeDecisions({
          settings, request, onCriterionUpdate, onProgress, directVisualDecision, signal, scopedGroups,
          transcription, subjectTranscription, decisionConnection, analysisModel, fetchImpl,
          onDiagnosticResult,
        });
      }
      const strategy = settings.diagnosticStrategy ?? 'single';
      if (strategy === 'single' && diagnosticTracking && settings.criterionByCriterion !== true && !hasQuestionContracts) {
        // Whole-rubric mode remains available as a controlled baseline in diagnostics.
        return sendGradingWithRepair(analysisModel, gradingPrompt, undefined, onChunk, { kind: 'model', stage: 'analysis' });
      }

      if (strategy === 'single') {
        return gradeCriteria({
          request, sendGradingWithRepair, analysisModel, gradingPrompt, onChunk, settings, endpoint, signal,
          fetchImpl, transcription, subjectTranscription, criterionSchema, gradingOutputTokens, analysisThink,
          onCriterionUpdate, onProgress, sendStream, diagnosticTracking, reportValidation, onDiagnosticResult,
        });
      }
      const runArbitration = (first: string, second: string) => arbitrateGrades(first, second, {
        request, transcription, arbitratorModel: settings.arbitratorModel?.trim() || analysisModel,
        sendStream, onChunk, onDiagnosticResult, analysisThink, validateGrading,
        getMetrics: () => lastDiagnosticMetrics,
      });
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
