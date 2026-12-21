import { sendChatCompletion } from '../../../shared/adapters/ai/openAiCompatibleTransport.ts';
import { GradingResponseFailure, gradingFailureOf } from '../../../shared/domain/gradingDiagnostics.ts';
import type { AiCallTiming } from '../../../shared/domain/aiCallScheduling.ts';
import { SharedResponsesContextLost, type SharedResponsesParent } from '../../../shared/domain/sharedResponsesContext.ts';
import { publishGradingDiagnostic, type GradingCallDiagnostic, type GradingTarget } from '../../../shared/ports/gradingDiagnostics.ts';
import { promptTrace, type PromptId } from '../../../shared/adapters/ai/prompts/promptRegistry.ts';
import { directDiagramPrefix } from './prompts/directDiagramPrompt.ts';
import type { DiagnosticModelResult, GradingProgressEvent, GradingRequest, OllamaSettings } from '../../ports/aiProvider.ts';
import { MAX_DIAGRAM_CRITERION_ATTEMPTS } from '../../domain/diagramRetryPolicy.ts';
import { diagnoseModelJson, type ModelJsonRepair } from '../../../shared/domain/modelJson.ts';
import { isLmStudioChat } from '../../../shared/domain/openAiCompletionStream.ts';
import { explainLmStudioContextLoadError } from '../../../shared/domain/lmStudioContextLoadError.ts';
import { sendLmStudioDiagramTurn } from '../../../shared/adapters/ai/lmStudioDiagramChat.ts';
import { sendLmStudioZoomDiagramTurn, type ZoomConversation } from '../../../shared/adapters/ai/lmStudioDiagramZoom.ts';
import { hasRepetitiveAnswerTail } from '../../../shared/domain/generationRepetition.ts';
import { annotateNetworkRequest } from '../../../shared/ports/networkRequestMetadata.ts';
import { hasTranscriptionDrift, readGenerationStream } from './generationStream.ts';
import { diagnosticEndpoint, checkOllamaReady } from './ollamaModels.ts';

interface StreamContext {
  settings: OllamaSettings;
  request: GradingRequest;
  fetchImpl: typeof fetch;
  requestedModels: Set<string>;
  gradingOutputTokens: number | undefined;
  nativeDiagramTransport: boolean;
  endpoint: string;
  providerName: string;
  directGenerativeVision: boolean;
  sharedParent: GradingRequest['sharedDiagramParent'];
  stablePrefix: ReturnType<typeof directDiagramPrefix> | undefined;
  chat: ZoomConversation | undefined;
  stableConversation: ZoomConversation | undefined;
  sharedConversation: ZoomConversation | undefined;
  usesResponses: boolean;
  originalDiagramImages: GradingRequest['images'];
  diagnosticTracking: boolean;
  onDiagnosticResult: ((result: DiagnosticModelResult) => void) | undefined;
  onProgress: ((event: GradingProgressEvent) => void) | undefined;
  signal: AbortSignal | undefined;
}

/** A distinct context for every generation. Concurrent copies never share diagnostics. */
export function createGradingStream(context: StreamContext, events: {
  call(value: GradingCallDiagnostic): void;
  metrics(value: Omit<DiagnosticModelResult, 'raw'>): void;
  unverified(): void;
}) {
  const {
    settings, request, fetchImpl, requestedModels, gradingOutputTokens,
    nativeDiagramTransport, endpoint, providerName, directGenerativeVision, sharedParent,
    stablePrefix, chat, stableConversation, sharedConversation, usesResponses, originalDiagramImages,
    diagnosticTracking, onDiagnosticResult, onProgress, signal,
  } = context;
  return async function sendStream(
    model: string,
    content: string,
    images?: string[],
    streamChunk?: (chunk: string) => void,
    json: boolean | Record<string, unknown> = false,
    think: boolean | string = false,
    tracking?: Pick<DiagnosticModelResult, 'kind' | 'stage' | 'purpose'> & { deferResult?: boolean; temperature?: number; contextTokenLimit?: number; generationTokenLimit?: number; stop?: string[]; repeatPenalty?: number; allowTruncated?: boolean; intent?: string; context?: string; onDoneReason?: (reason: string) => void; onSuspiciousStop?: () => void; pageIndex?: number; promptId?: PromptId; target?: GradingTarget; attempt?: number; generationRetry?: boolean; repairDiagramOutput?: 'full' | 'points';
      textParent?: SharedResponsesParent;
      onCallDiagnostic?: (call: GradingCallDiagnostic) => void;
      onMetrics?: (metrics: Omit<DiagnosticModelResult, 'raw'>) => void;
    },
    timing?: AiCallTiming,
  ): Promise<string> {
    const independentReview = tracking?.promptId === 'diagram.fact-review';
    const stableTurn = Boolean(stablePrefix && images?.length);
    const textParent = tracking?.textParent;
    const textConversation: ZoomConversation | undefined = textParent ? { responseId: textParent.responseId } : undefined;
    const baseConversation = textConversation ?? sharedConversation ?? (stableTurn ? stableConversation : chat);
    const turnUsesResponses = usesResponses || Boolean(textConversation);
    const kind = tracking?.generationRetry ? 'retry' : tracking?.promptId?.endsWith('-repair') ? 'repair' : request.aiCallKind ?? 'generation';
    if (request.scheduleAiCall && !timing && !(turnUsesResponses && (baseConversation || independentReview && chat))) {
      return request.scheduleAiCall({ kind, attempt: request.diagramCriterionAttempt, images: images?.length ?? 0 },
        metrics => sendStream(model, content, images, streamChunk, json, think, tracking, metrics));
    }
    const inspectedResponseId = tracking?.repairDiagramOutput ? baseConversation?.inspectedResponseId : undefined;
    // A repair after inspection can still see the crop on its own branch.
    if (baseConversation && (sharedParent || stableTurn)) baseConversation.responseId = inspectedResponseId ?? sharedParent?.responseId;
    const turnChat = independentReview && chat && !sharedConversation ? {} : baseConversation;
    const turnZoom = !textConversation && !independentReview && settings.smartZoom === true
      && !(baseConversation?.adaptive && (inspectedResponseId || tracking?.repairDiagramOutput === 'points'));
    if (turnChat?.responseId && !independentReview) images = undefined;
    const startedAt = Date.now();
    if (gradingOutputTokens && (tracking?.stage === 'analysis' || tracking?.stage === 'arbitration')) {
      tracking = { ...tracking, generationTokenLimit: gradingOutputTokens };
    }
    // Sampling overrides are for generative grading, not OCR/reading.
    // Undefined means never send the field and keep the model's native defaults.
    const analysisSampling = tracking?.stage === 'analysis' || tracking?.stage === 'arbitration';
    const target = tracking?.target ?? request.gradingTarget;
    const call: GradingCallDiagnostic | undefined = target && json && analysisSampling
      ? { id: crypto.randomUUID(), target, attempt: tracking?.attempt ?? request.diagramCriterionAttempt ?? 1,
          purpose: tracking?.generationRetry ? 'retry' : tracking?.promptId?.endsWith('-repair') ? 'repair' : 'grading',
          validation: 'pending' }
      : undefined;
    if (call) {
      if (tracking?.onCallDiagnostic) tracking.onCallDiagnostic(call);
      else events.call(call);
    }
    const setMetrics = (metrics: Omit<DiagnosticModelResult, 'raw'>) => {
      if (tracking?.onMetrics) tracking.onMetrics(metrics);
      else events.metrics(metrics);
    };
    const recordUnavailable = () => {
      if (!call || call.validation !== 'pending') return;
      call.validation = 'not-run';
      call.durationMs = Date.now() - startedAt;
      publishGradingDiagnostic({ type: 'call', call: { ...call } });
    };
    const temperature = analysisSampling ? settings.analysisTemperature : tracking?.temperature;
    const topP = analysisSampling ? settings.analysisTopP : undefined;
    const requestTransport = turnChat ? (turnUsesResponses ? 'lmstudio-responses' : 'lmstudio-chat') : (settings.apiCompatible ? 'openai' : 'ollama');
    const reasoningControl = settings.apiCompatible && settings.omitReasoningParameter ? 'default' : think ? 'on' : 'off';
    const topK = analysisSampling && (requestTransport === 'ollama' || requestTransport === 'lmstudio-chat') ? settings.analysisTopK : undefined;
    const activeRequestPayloads: unknown[] = [];
    // Model metadata probes (/api/tags, /api/show) do not generate answers.
    // Each new correction can also create a fresh provider, resetting its
    // model cache. Apply the same deadline to EVERY local generation call,
    // not merely the first one seen by this provider.
    const coldStartRequest = !settings.apiCompatible && !requestedModels.has(model);
    const firstResponseTimeoutMs = 20 * 60 * 1000;
    const firstResponseTimeoutMessage = `Le modèle « ${model} » n’a pas envoyé de première réponse après 20 minutes. Le délai n’indique pas une erreur du barème. Vérifiez Ollama avec « ollama ps », puis relancez la correction ou essayez un modèle plus léger.`;
    let timedOut = false;
    const requestAbortController = new AbortController();
    const relayAbort = () => requestAbortController.abort();
    if (signal?.aborted) relayAbort();
    else signal?.addEventListener('abort', relayAbort, { once: true });
    const timeoutId = !settings.apiCompatible || timing
      ? setTimeout(() => {
        timedOut = true;
        // Expose the reason to the network inspector. An unlabeled
        // AbortError previously appeared as "ERR" with no explanation.
        requestAbortController.abort(new DOMException(firstResponseTimeoutMessage, 'TimeoutError'));
      }, firstResponseTimeoutMs)
      : null;
    const clearFirstResponseTimeout = () => { if (timeoutId !== null) clearTimeout(timeoutId); };
    const finishRequest = () => {
      clearFirstResponseTimeout();
      signal?.removeEventListener('abort', relayAbort);
    };
    let response: Response;
    let partialContent = '';
    let diagnosticResultEmitted = false;
    let completedRequestMetrics: Omit<DiagnosticModelResult, 'raw'> | null = null;
    const buildRequestMetrics = (): Omit<DiagnosticModelResult, 'raw'> | null => {
      if (!tracking || !diagnosticTracking) return null;
      return {
        kind: tracking.kind,
        stage: tracking.stage,
        ...(tracking.purpose ? { purpose: tracking.purpose } : {}),
        model,
        ...(tracking.promptId ? promptTrace(tracking.promptId) : {}),
        ...(activeRequestPayloads?.length ? { requestPayload: JSON.stringify({ attempts: activeRequestPayloads }, null, 2) } : { requestPrompt: content }),
        requestMetadata: {
          provider: settings.apiCompatible ? 'openai-compatible' : 'ollama',
          endpoint: diagnosticEndpoint(settings.endpoint),
          transport: requestTransport, reasoningControl,
          stream: true,
          think: Boolean(think),
          ...(typeof think === 'string' ? { thinkLevel: think } : {}),
          ...(json ? { format: json === true ? 'json' as const : 'json-schema' as const } : {}),
          imageCount: images?.length ?? 0,
          keepAlive: '5m (Ollama default)',
          options: {
            contextTokens: tracking.contextTokenLimit ?? (tracking.kind === 'vision' ? 4096 : 8192),
            generationTokenLimit: tracking.generationTokenLimit ?? 2048,
            ...(temperature !== undefined ? { temperature } : {}),
            ...(topP !== undefined ? { topP } : {}),
            ...(topK !== undefined ? { topK } : {}),
            ...(tracking.stop ? { stop: tracking.stop } : {}),
            ...(tracking.repeatPenalty !== undefined ? { repeatPenalty: tracking.repeatPenalty } : {}),
            ...(settings.apiCompatible && settings.transcriptionPenaltyParameter === 'frequency_penalty' && settings.transcriptionFrequencyPenalty !== undefined
              ? { frequencyPenalty: settings.transcriptionFrequencyPenalty } : {}),
          },
        },
        elapsedMs: Date.now() - startedAt,
        contextTokens: tracking.contextTokenLimit ?? (tracking.kind === 'vision' ? 4096 : 8192),
        generationTokenLimit: tracking.generationTokenLimit ?? 2048,
      };
    };
    const publishFailedCall = (cause: unknown) => {
      if (call) call.failure ??= gradingFailureOf(cause);
      recordUnavailable();
      const metrics = buildRequestMetrics();
      if (!metrics) return;
      const error = cause instanceof Error ? cause.message : String(cause);
      const failureMetrics = completedRequestMetrics ? { ...metrics, ...completedRequestMetrics } : metrics;
      setMetrics(failureMetrics);
      onDiagnosticResult?.({ ...failureMetrics, raw: failureMetrics.promptId === 'vision.copy-transcription' ? '' : partialContent, error });
      diagnosticResultEmitted = true;
    };
    try {
      if (signal?.aborted) throw new DOMException('Traitement interrompu par l’enseignant.', 'AbortError');
      const requestBody = {
          model,
          stream: true,
          think,
          options: {
            // Keep the analysis budget generous while limiting vision memory on Intel Macs.
            num_ctx: tracking?.contextTokenLimit ?? (tracking?.kind === 'vision' ? 4096 : 8192),
            num_predict: tracking?.generationTokenLimit ?? 2048,
            ...(temperature !== undefined ? { temperature } : {}),
            ...(topP !== undefined ? { top_p: topP } : {}),
            ...(topK !== undefined ? { top_k: topK } : {}),
            ...(tracking?.stop ? { stop: tracking.stop } : {}),
            ...(tracking?.repeatPenalty !== undefined ? { repeat_penalty: tracking.repeatPenalty } : {}),
          },
          ...(json ? { format: json === true ? 'json' : json } : {}),
          ...(stableTurn && settings.apiCompatible ? { multimodalPrefix: stablePrefix } : {}),
          ...(textParent ? { store: false } : sharedParent || (stableTurn && chat) ? { store: turnZoom } : {}),
          messages: [...(stableTurn && !settings.apiCompatible ? [{ role: 'system', content: stablePrefix! }] : []), { role: 'user', content, ...(images?.length ? { images } : {}) }],
      };
      if (!settings.apiCompatible && activeRequestPayloads) {
        const messages = requestBody.messages.map(message => ({
          ...message,
          ...(message.images ? { images: message.images.map(image =>
            `[IMAGE REDACTED · ${image.startsWith('data:') ? image.slice(5, image.indexOf(';')) : 'base64'}]`,
          ) } : {}),
        }));
        activeRequestPayloads.push({ ...requestBody, messages });
      }
      const intent = tracking?.intent ?? (tracking?.kind === 'vision' ? 'Lire et transcrire une page' : tracking?.kind === 'arbitrator' ? 'Arbitrer les propositions de correction' : tracking?.stage === 'analysis' ? 'Évaluer la copie selon le barème' : 'Analyser une demande de correction');
      const context = tracking?.context ?? (request.images?.length ? `Copie · ${request.images.map((image) => image.fileName).filter(Boolean).join(', ') || `${request.images.length} page(s)`}` : 'Analyse sans relecture des images');
      const init = annotateNetworkRequest({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: turnChat || settings.apiCompatible ? undefined : JSON.stringify(requestBody),
        signal: requestAbortController.signal,
        ...(settings.textCriteriaExecution?.sharedContext || settings.hybridVisualChoice || request.syntheticDiagramExperiment || request.localSharedDiagramContext ? { redirect: 'error' as const, credentials: 'omit' as const } : {}),
      }, request.diagramCriterionLabel
        ? (sharedParent ? 'Branche fille · ' : '') + intent + ' · ' + request.diagramCriterionLabel + (request.diagramCriterionAttempt ? ` · tentative ${request.diagramCriterionAttempt}/${MAX_DIAGRAM_CRITERION_ATTEMPTS}` : '')
        : (textParent ? 'Branche fille · ' : '') + intent, `Modèle ${model} · ${context}`, call);
      response = turnChat && turnUsesResponses
        ? await sendLmStudioZoomDiagramTurn(endpoint, settings.apiKey ?? '', turnChat,
            { ...requestBody, contextRole: textParent ? 'child' : sharedParent ? inspectedResponseId ? 'continuation' : 'child' : undefined, onRound: request.onResponsesRound,
              onVisualConclusion: outcome => {
                if (outcome.noCropAfterInspection) events.unverified();
                if (call && outcome.rejected > 0) call.rejectedZooms = outcome.rejected;
              },
              schedule: request.scheduleAiCall, scheduledKind: kind, scheduledAttempt: request.diagramCriterionAttempt,
              roundKind: tracking?.promptId?.includes('repair') ? 'repair' : 'generation', traceResponses: settings.traceResponses || stableTurn, criterionLabel: request.diagramCriterionLabel, zoomBudget: settings.smartZoomBudget, omitReasoningParameter: settings.omitReasoningParameter },
            originalDiagramImages ?? [], init, fetchImpl, payload => activeRequestPayloads?.push(payload), undefined, turnZoom)
        : turnChat
          ? await sendLmStudioDiagramTurn(endpoint, settings.apiKey ?? '', turnChat, { ...requestBody, omitReasoningParameter: settings.omitReasoningParameter, contextLength: settings.contextLength }, init, fetchImpl, payload => activeRequestPayloads?.push(payload))
          : settings.apiCompatible
            ? await sendChatCompletion({
                endpoint: settings.endpoint,
                apiKey: settings.apiKey ?? '',
                repetitionPenaltyParameter: settings.transcriptionPenaltyParameter,
                frequencyPenalty: settings.transcriptionFrequencyPenalty,
                omitReasoningParameter: settings.omitReasoningParameter,
                onRequest: (payload) => { try { activeRequestPayloads?.push(JSON.parse(payload)); } catch { activeRequestPayloads?.push({ preview: payload }); } },
              }, requestBody, init, fetchImpl)
            : await fetchImpl(`${endpoint}/api/chat`, init);
      if (!timing) clearFirstResponseTimeout();
    } catch (cause) {
      finishRequest();
      if (timedOut) {
        const timeoutError = new GradingResponseFailure('transport', firstResponseTimeoutMessage);
        publishFailedCall(timeoutError);
        throw timeoutError;
      }
      if (signal?.aborted) throw new DOMException('Traitement interrompu par l’enseignant.', 'AbortError');
      if (call && cause instanceof SharedResponsesContextLost) call.failure = 'provider';
      if (cause instanceof GradingResponseFailure || cause instanceof SharedResponsesContextLost) {
        publishFailedCall(cause);
        throw cause;
      }
      const detail = cause instanceof Error ? cause.message : 'cause inconnue';
      const transport = /fetch|network|load failed|réseau|socket|connection reset|timeout/i.test(detail);
      const failure = new GradingResponseFailure(transport ? 'transport' : 'engine', transport
        ? `Connexion à ${providerName} interrompue pendant le traitement (modèle « ${model} », ${request.images?.length ?? 0} image(s)). Vérifiez l’adresse du fournisseur, le token et la disponibilité du modèle. Détail réseau : ${detail}`
        : `Erreur interne pendant le traitement de la réponse IA : ${detail}`, cause);
      publishFailedCall(failure);
      throw failure;
    }
    if (timing) timing.httpStatus = response.status;
    if (!response.ok) {
      finishRequest();
      if (response.status === 404 && coldStartRequest && !settings.apiCompatible) {
        try {
          await checkOllamaReady({ ...settings, model }, fetchImpl);
        } catch (readinessCause) {
          publishFailedCall(readinessCause);
          throw readinessCause;
        }
      }
      const modelUnavailable = directGenerativeVision && nativeDiagramTransport && [404, 500, 503].includes(response.status)
        && /\bmodel does not exist\b/i.test(await response.text().catch(() => ''));
      const serverError = response.status === 400 && settings.apiCompatible && isLmStudioChat(endpoint)
        ? explainLmStudioContextLoadError(await response.clone().text().catch(() => '')) : null;
      const error = new GradingResponseFailure('provider', serverError ?? `${providerName} a répondu avec le statut HTTP ${response.status} pour le modèle « ${model} ».${modelUnavailable ? ' Model does not exist.' : ''}`);
      if (timing) requestAbortController.abort();
      if (call) call.failure = 'provider';
      publishFailedCall(error);
      throw error;
    }
    if (!settings.apiCompatible) requestedModels.add(model);
    try {
      let firstTokenReported = false;
      let lastTokenAt: number | undefined;
      const result = await readGenerationStream(response, (chunk) => {
        partialContent += chunk;
        if (chunk && timing) {
          const now = performance.now();
          const gaps = timing.interruptionMs ??= [];
          if (lastTokenAt !== undefined && now - lastTokenAt >= 500 && gaps.length < 50) gaps.push(now - lastTokenAt);
          lastTokenAt = now;
        }
        if (chunk && !firstTokenReported) {
          firstTokenReported = true;
          if (timing) timing.ttftMs = Date.now() - startedAt;
          onProgress?.({
            type: 'first-token',
            role: tracking?.kind === 'vision' ? 'reading' : 'analysis',
            ...(tracking?.pageIndex !== undefined ? { pageIndex: tracking.pageIndex } : {}),
          });
        }
        streamChunk?.(chunk);
        return tracking?.stage === 'reading'
          ? hasTranscriptionDrift(partialContent)
          : tracking?.stage === 'analysis' && hasRepetitiveAnswerTail(partialContent);
      }, requestTransport === 'openai' ? 'sse' : 'ndjson');
      signal?.throwIfAborted();
      if (timing) Object.assign(timing, {
        prefillMs: result.promptEvaluationMs, generationMs: result.generationMs,
        inputTokens: result.promptTokens, cachedTokens: result.cachedPromptTokens, outputTokens: result.generatedTokens,
        providerStatus: result.providerStatus,
      });
      if (result.suspiciousStop) tracking?.onSuspiciousStop?.();
      // The network inspector keeps a clone of the HTTP response. Cancel
      // the request itself as well, otherwise that clone can keep the model
      // generating after the grading reader has stopped consuming tokens.
      if (result.suspiciousStop && tracking?.stage === 'analysis') {
        requestAbortController.abort(new DOMException('Génération répétitive détectée.', 'AbortError'));
      }
      const repetitionError = result.suspiciousStop && tracking?.stage === 'analysis'
        ? 'Génération répétitive détectée dans la réponse du modèle : flux arrêté avant épuisement des tokens [diagram-output:repetition]. Aucune note attribuée. Essayez sans Thinking ou avec un autre niveau de raisonnement.'
        : null;
      let emptyResponseError: string | undefined;
      if (!result.content.trim()) {
        if (result.doneReason === 'length') {
          emptyResponseError = 'Limite de génération atteinte sans réponse finale.';
        } else if (turnUsesResponses) {
          emptyResponseError = result.thinkingPresent
            ? 'LM Studio Responses a renvoyé un raisonnement mais aucune réponse finale exploitable. Vérifiez le réglage Thinking du modèle et le budget de génération. Aucune note n’a été attribuée.'
            : 'LM Studio Responses a renvoyé une réponse vide.';
        } else {
          emptyResponseError = result.thinkingPresent
            ? 'Ollama a produit un raisonnement interne mais aucune réponse finale exploitable (message.content vide). Désactivez le mode thinking ou essayez un autre modèle.'
            : 'Ollama a retourné une réponse vide.';
        }
      }
      if (tracking && typeof result.loadMs === 'number' && result.loadMs > 0) {
        onProgress?.({ type: 'model-load', role: tracking.kind === 'vision' ? 'reading' : 'analysis', durationMs: result.loadMs });
      }
      let gradingContent = result.content;
      let inferredIncrementalLimit = false;
      let localJsonRepair: ModelJsonRepair | undefined;
      const gradingJson = Boolean(json && analysisSampling);
      const unexpectedFinish = result.doneReason
        ? !['stop', 'length', 'no_verdict'].includes(result.doneReason)
        : !result.completed;
      const interruptionError = gradingJson && unexpectedFinish
        ? 'Génération interrompue avant la réponse finale' + (result.doneReason ? ' (' + result.doneReason + ')' : '') + '.'
        : null;
      // Responses reports usage across the entire zoom conversation.
      // Completion of the final turn, rather than cumulative usage, gates repair.
      const completedGeneration = turnUsesResponses ? result.providerStatus === 'completed' && result.doneReason === 'stop'
        : result.doneReason === 'stop' || (chat && result.completed && result.doneReason === undefined &&
          (result.generatedTokens ?? 0) < (tracking?.generationTokenLimit ?? 2048));
      if (call) {
        call.providerStatus = result.providerStatus ?? (completedGeneration ? 'completed' : undefined);
        call.finishReason = result.doneReason;
        call.promptTokens = result.promptTokens;
        call.generatedTokens = result.generatedTokens;
      }
      if (gradingJson && !repetitionError && !interruptionError && !emptyResponseError && result.doneReason !== 'length') {
        const normalizationStarted = performance.now();
        const { normalized, syntax, repair, position } = diagnoseModelJson(result.content, Boolean(completedGeneration));
        if (completedGeneration && normalized !== undefined) gradingContent = normalized;
        if (completedGeneration && repair !== 'envelope') localJsonRepair = repair;
        // A single text criterion can hit the outbound limit while Responses
        // still reports completed/stop. A valid or locally repairable JSON
        // at the same token count is not evidence of truncation.
        inferredIncrementalLimit = !turnZoom && syntax === 'invalid' &&
          (tracking?.promptId === 'grading.incremental' || tracking?.promptId === 'grading.incremental-repair') &&
          result.generatedTokens !== undefined && result.generatedTokens >= (tracking.generationTokenLimit ?? 2048);

        if (call) {
          Object.assign(call, { syntax, repair, position, durationMs: Date.now() - startedAt,
            ...(syntax !== 'valid' ? { normalizationMs: performance.now() - normalizationStarted } : {}) });
          if (inferredIncrementalLimit) {
            call.failure = 'generation';
            recordUnavailable();
          } else {
            publishGradingDiagnostic({ type: 'call', call: { ...call },
              ...(syntax === 'repairable' ? { normalized } : {}) });
          }
        }
      } else {
        if (call && gradingJson) call.failure = 'generation';
        recordUnavailable();
      }
      if (tracking && diagnosticTracking) {
        const metrics: Omit<DiagnosticModelResult, 'raw'> = {
          kind: tracking.kind,
          stage: tracking.stage,
          ...(tracking.purpose ? { purpose: tracking.purpose } : {}),
          model,
          ...(tracking.promptId ? promptTrace(tracking.promptId) : {}),
          ...(activeRequestPayloads?.length ? { requestPayload: JSON.stringify({ attempts: activeRequestPayloads }, null, 2) } : { requestPrompt: content }),
          requestMetadata: {
            provider: settings.apiCompatible ? 'openai-compatible' : 'ollama',
            endpoint: diagnosticEndpoint(settings.endpoint),
            transport: requestTransport, reasoningControl,
            stream: true,
            think: Boolean(think),
            ...(typeof think === 'string' ? { thinkLevel: think } : {}),
            ...(json ? { format: json === true ? 'json' as const : 'json-schema' as const } : {}),
            imageCount: images?.length ?? 0,
            keepAlive: '5m (Ollama default)',
            options: {
              contextTokens: tracking.contextTokenLimit ?? (tracking.kind === 'vision' ? 4096 : 8192),
              generationTokenLimit: tracking.generationTokenLimit ?? 2048,
              ...(temperature !== undefined ? { temperature } : {}),
              ...(topP !== undefined ? { topP } : {}),
              ...(topK !== undefined ? { topK } : {}),
              ...(tracking?.stop ? { stop: tracking.stop } : {}),
              ...(tracking?.repeatPenalty !== undefined ? { repeatPenalty: tracking.repeatPenalty } : {}),
              ...(settings.apiCompatible && settings.transcriptionPenaltyParameter === 'frequency_penalty' && settings.transcriptionFrequencyPenalty !== undefined
                ? { frequencyPenalty: settings.transcriptionFrequencyPenalty } : {}),
            },
          },
          elapsedMs: Date.now() - startedAt,
          ...(result.promptTokens !== undefined ? { promptTokens: result.promptTokens } : {}),
          ...(result.cachedPromptTokens !== undefined ? { cachedPromptTokens: result.cachedPromptTokens } : {}),
          ...(result.generatedTokens !== undefined ? { generatedTokens: result.generatedTokens } : {}),
          ...(result.totalTokens !== undefined ? { totalTokens: result.totalTokens } : {}),
          ...(result.promptEvaluationMs !== undefined ? { promptEvaluationMs: result.promptEvaluationMs } : {}),
          ...(result.generationMs !== undefined ? { generationMs: result.generationMs } : {}),
          ...(result.providerDurationMs !== undefined ? { providerDurationMs: result.providerDurationMs } : {}),
          ...(result.loadMs !== undefined ? { loadMs: result.loadMs } : {}),
          ...(result.tokensPerSecond !== undefined ? { tokensPerSecond: result.tokensPerSecond } : {}),
          ...(result.doneReason ? { doneReason: result.doneReason } : {}),
          thinkingPresent: result.thinkingPresent,
          ...(localJsonRepair ? { localJsonRepair } : {}),
          contextTokens: tracking.contextTokenLimit ?? (tracking.kind === 'vision' ? 4096 : 8192),
          generationTokenLimit: tracking.generationTokenLimit ?? 2048,
        };
        setMetrics(metrics);
        completedRequestMetrics = metrics;
        if (!tracking.deferResult) {
          const error = repetitionError ?? interruptionError ?? emptyResponseError;
          onDiagnosticResult?.({ ...metrics, raw: metrics.promptId === 'vision.copy-transcription' ? '' : result.content,
            ...(error ? { error } : {}) });
          diagnosticResultEmitted = true;
        }
      }
      if (result.doneReason) tracking?.onDoneReason?.(result.doneReason);
      // Never parse, retry or award points from a looping partial JSON answer.
      if (repetitionError) throw new GradingResponseFailure('generation', repetitionError);
      if (interruptionError) throw new GradingResponseFailure('generation', interruptionError);
      if (inferredIncrementalLimit) {
        const budget = tracking?.generationTokenLimit ?? 2048;
        throw new GradingResponseFailure('generation',
          `Limite de génération atteinte : le JSON s’arrête avant la fin après ${result.generatedTokens} tokens sur un budget de ${budget}. Aucune note n’est attribuée à ce critère.`);
      }
      if (result.doneReason === 'length' && !tracking?.allowTruncated) {
        throw new GradingResponseFailure('generation', `Analyse incomplète : ${providerName} a atteint la limite de génération (done_reason=length, num_predict=${tracking?.generationTokenLimit ?? 2048}). La réponse partielle n’est pas exploitable comme correction. Réduisez la longueur des données ou relancez avec un budget adapté.`);
      }
      if (!result.content.trim() && result.doneReason === 'length') {
        const id = tracking?.promptId;
        const isDirectGrading = id === 'diagram.direct-grading' || id === 'diagram.fact-grading'
          || id === 'diagram.direct-stable-prefix-grading' || id === 'diagram.fact-stable-prefix-grading';
        if (request.retryDiagramGenerationLimit && isDirectGrading) {
          finishRequest();
          return ''; // The direct-image loop handles both empty and partial length stops.
        }
        const isDirectDiagram = isDirectGrading || id === 'diagram.direct-repair' || id === 'diagram.direct-stable-prefix-repair';
        throw new GradingResponseFailure('generation', `Limite de génération atteinte sans réponse finale (done_reason=length, num_predict=${tracking?.generationTokenLimit ?? 2048}).${isDirectDiagram ? ' [diagram-output:generation-limit]' : ''} Réessayez avec un modèle plus rapide ou un barème plus court ; aucune note n’a été attribuée.`);
      }
      if (emptyResponseError) throw new GradingResponseFailure('generation', emptyResponseError);
      requestedModels.add(model);
      finishRequest();
      return gradingContent;
    } catch (cause) {
      finishRequest();
      if (timing) requestAbortController.abort();
      if (timedOut) {
        const timeoutError = new GradingResponseFailure('transport', firstResponseTimeoutMessage);
        if (!diagnosticResultEmitted) publishFailedCall(timeoutError);
        throw timeoutError;
      }
      if (signal?.aborted) throw new DOMException('Traitement interrompu par l’enseignant.', 'AbortError');
      if (cause instanceof SyntaxError) {
        const error = new GradingResponseFailure('generation', `Le flux envoyé par ${providerName} est mal formé. Vérifiez la compatibilité du serveur.`);
        publishFailedCall(error);
        throw error;
      }
      // A completed trace is already emitted above; this also records interrupted reads
      // with the exact prompt and every text chunk received before the interruption.
      if (!diagnosticResultEmitted) publishFailedCall(cause);
      throw cause;
    }
  };
}
