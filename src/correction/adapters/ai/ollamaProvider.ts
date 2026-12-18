import { GradingResponseFailure, gradingFailureOf } from '../../../shared/domain/gradingDiagnostics.ts';
import type { AiCallTiming } from '../../../shared/domain/aiCallScheduling.ts';
import { SharedResponsesContextLost, supportsSharedResponsesContext, type SharedResponsesParent } from '../../../shared/domain/sharedResponsesContext.ts';
import { createDiagramFactReview } from './diagramFactReview.ts';
import { gradingTarget, publishGradingDiagnostic, type GradingCallDiagnostic, type GradingTarget } from '../../../shared/ports/gradingDiagnostics.ts';
import { discoverCompatibleModels } from '../../../shared/adapters/ai/compatibleModelDiscovery.ts';
import { aiTransport, supportsLocalSystemOne } from '../../../shared/domain/lmStudioTransport.ts';
import { arrowContext } from '../../../shared/adapters/image/arrowContext.ts';
import { questionGroups, scopedCriterionInput } from '../../domain/questionContract.ts';
import { promptTrace, type PromptId } from '../../../shared/adapters/ai/prompts/promptRegistry.ts';
import { MODEL_READINESS_PROBE_PROMPT } from '../../../shared/adapters/ai/prompts/modelProbePrompt.ts';
import { buildArbitrationPrompt, buildArbitrationRepairPrompt, buildIncrementalGradingRepairPrompt, buildGradingRepairPrompt } from './prompts/repairPrompts.ts';
import { buildSubjectReferencePrompt, buildStudentIdentityFallbackPrompt, buildTeacherAnnotationRepairPrompt, buildRubricPageTranscriptionPrompt } from './prompts/visionPrompts.ts';
import { buildFullGradingPrompt } from './prompts/fullGradingPrompt.ts';
import { buildDirectDiagramPrompt, buildDirectDiagramPointRepairPrompt, buildDirectDiagramPointsRepairPrompt, directDiagramPrefix } from './prompts/directDiagramPrompt.ts';
import { prepareVisionPages, resizeVisionImage } from '../../../shared/adapters/image/resizeVisionImage.ts';
import { holdUncertainGlobalDiagramGrade, directDiagramSchema, parseDirectDiagramOutput, findInvalidDiagramPoints, directDiagramPointRepairSchema, directDiagramPointsRepairSchema, applyDirectDiagramPointRepair, applyDirectDiagramPointsRepair, diagramInvalidPointMarkers, directDiagramGenerationTokenLimit } from './directDiagramOutput.ts';
import { buildTranscriptionPrompt, buildStudentIdentityPrompt, buildTeacherAnnotationPrompt } from './prompts/visionPrompts.ts';
import { requireCorrectionMethodAvailable } from '../../../shared/domain/correctionMethod.ts';
import { isVisualDecisionModel, prepareSystemOneRubric, scoreSystemOneRubric } from '../../domain/systemOneDecision.ts';
import { requestSystemOneDecision } from './systemOneTransport.ts';
import type { CriterionAnalysisUpdate, DiagnosticModelResult, GradingProgressEvent, GradingProvider, GradingRequest, ImageInput, OllamaModel, OllamaSettings } from '../../ports/aiProvider.ts';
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
import { MAX_DIAGRAM_CRITERION_ATTEMPTS } from '../../domain/diagramRetryPolicy.ts';
import { parseArbitrationDecisions } from '../../domain/arbitrationDecision.ts';
import { diagnoseModelJson, parseModelJson, type ModelJsonRepair } from '../../../shared/domain/modelJson.ts';
import { isLmStudioChat } from '../../../shared/domain/openAiCompletionStream.ts';
import { explainLmStudioContextLoadError } from '../../../shared/domain/lmStudioContextLoadError.ts';
import { compatibleEndpoint, sendLmStudioDiagramTurn } from '../../../shared/adapters/ai/lmStudioDiagramChat.ts';
import { sendLmStudioZoomDiagramTurn, type ZoomConversation } from '../../../shared/adapters/ai/lmStudioDiagramZoom.ts';
import { createOpenAiCompatibleFetch } from '../../../shared/adapters/ai/openAiCompatibleTransport.ts';
import { hasRepetitiveAnswerTail } from '../../../shared/domain/generationRepetition.ts';
import { currentFetch } from '../../../shared/adapters/ai/currentFetch.ts';
import { cropStudentIdentityHeader } from './studentIdentityImage.ts';
import { annotateNetworkRequest } from '../../../shared/ports/networkRequestMetadata.ts';
import { formatTeacherAnnotations, isDeletionOnlyTranscription, parseTeacherAnnotationDetection, removeConfirmedTeacherAnnotation, type TeacherAnnotationReviewCandidate, type TeacherAnnotationReviewDecision } from '../../domain/teacherAnnotations.ts';
import { buildRubricStructuringPrompt, formatRubricTranscriptionChunk, hasRunawayRubricDecimal, RUBRIC_POINTS_DECIMAL_PATTERN, RUBRIC_STRUCTURING_CHUNK_OUTPUT_TOKENS, RUBRIC_STRUCTURING_MAX_OUTPUT_TOKENS, splitRubricTranscriptions } from './rubricStructuring.ts';
import { recoverRubricResponse } from './rubricResponseRecovery.ts';
import { restoreExplicitRubricGroups } from './rubricExplicitGroups.ts';

interface OllamaChatResponse {
  message?: { content?: string; thinking?: string };
  error?: string;
  done?: boolean;
  done_reason?: string;
  provider_status?: string;
  tokens_per_second?: number;
  prompt_eval_count?: number;
  prompt_eval_cached_count?: number;
  eval_count?: number;
  total_duration?: number;
  load_duration?: number;
  prompt_eval_duration?: number;
  eval_duration?: number;
  /** Usage shape exposed by OpenAI-compatible streaming proxies, when enabled. */
  usage?: { prompt_tokens?: number; prompt_tokens_details?: { cached_tokens?: number }; completion_tokens?: number; total_tokens?: number };
}

interface OllamaStreamResult {
  content: string;
  providerDurationMs?: number;
  promptTokens?: number;
  cachedPromptTokens?: number;
  generatedTokens?: number;
  totalTokens?: number;
  promptEvaluationMs?: number;
  generationMs?: number;
  loadMs?: number;
  tokensPerSecond?: number;
  doneReason?: string;
  completed: boolean;
  providerStatus?: string;
  thinkingPresent: boolean;
  suspiciousStop: boolean;
}

function nanosecondsToMilliseconds(value: number | undefined): number | undefined {
  return value === undefined || !Number.isFinite(value) ? undefined : Math.round(value / 1_000_000 * 100) / 100;
}

function hasTranscriptionDrift(content: string): boolean {
  if (/(?:\r?\n){4}$/.test(content)) return true;

  // Vision models often repeat the same OCR line with one or more blank lines
  // between occurrences. Ignore blank lines when inspecting the trailing run.
  const nonEmptyLines = content
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const last = nonEmptyLines.at(-1);
  if (!last) return false;

  let repeats = 0;
  for (let index = nonEmptyLines.length - 2; index >= 0 && nonEmptyLines[index] === last; index -= 1) {
    repeats += 1;
  }
  return repeats >= 2;
}

export async function readOllamaStream(response: Response, onChunk?: (chunk: string) => boolean | void): Promise<OllamaStreamResult> {
  if (!response.body) throw new Error('Ollama n’a pas fourni de flux de réponse lisible.');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';
  let thinkingPresent = false;
  let suspiciousStop = false;
  let finalEvent: OllamaChatResponse | undefined;
  const consumeLine = (line: string) => {
    if (!line.trim()) return;
    const event = JSON.parse(line) as OllamaChatResponse;
    if (event.error) throw new Error('Ollama signale une erreur pendant la génération.');
    const chunk = event.message?.content ?? '';
    if (event.message?.thinking?.trim()) thinkingPresent = true;
    if (chunk) {
      content += chunk;
      if (onChunk?.(chunk) === true) suspiciousStop = true;
    }
    if (event.done || event.done_reason !== undefined || event.prompt_eval_count !== undefined || event.eval_count !== undefined || event.usage !== undefined) {
      // Keep usage if a compatible endpoint emits it separately from the final done event.
      finalEvent = {
        ...finalEvent,
        ...event,
        prompt_eval_count: event.prompt_eval_count ?? finalEvent?.prompt_eval_count,
        prompt_eval_cached_count: event.prompt_eval_cached_count ?? finalEvent?.prompt_eval_cached_count,
        eval_count: event.eval_count ?? finalEvent?.eval_count,
        usage: event.usage ?? finalEvent?.usage,
        eval_duration: event.eval_duration ?? finalEvent?.eval_duration,
        total_duration: event.total_duration ?? finalEvent?.total_duration,
        done_reason: event.done_reason ?? finalEvent?.done_reason,
        prompt_eval_duration: event.prompt_eval_duration ?? finalEvent?.prompt_eval_duration,
        load_duration: event.load_duration ?? finalEvent?.load_duration,
      };
    }
  };
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        consumeLine(line);
        if (suspiciousStop) {
          await reader.cancel('Dérive de transcription détectée côté client.');
          break;
        }
      }
      if (suspiciousStop) break;
    }
    if (!suspiciousStop) {
      buffer += decoder.decode();
      consumeLine(buffer);
    }
  } finally { reader.releaseLock(); }
  const promptTokens = typeof finalEvent?.prompt_eval_count === 'number'
    ? finalEvent.prompt_eval_count
    : typeof finalEvent?.usage?.prompt_tokens === 'number' ? finalEvent.usage.prompt_tokens : undefined;
  const reportedCache = finalEvent?.prompt_eval_cached_count ?? finalEvent?.usage?.prompt_tokens_details?.cached_tokens;
  const cachedPromptTokens = typeof reportedCache === 'number' && Number.isSafeInteger(reportedCache) && reportedCache >= 0
    ? reportedCache : undefined;
  const generatedTokens = typeof finalEvent?.eval_count === 'number'
    ? finalEvent.eval_count
    : typeof finalEvent?.usage?.completion_tokens === 'number' ? finalEvent.usage.completion_tokens : undefined;
  const reportedTotalTokens = typeof finalEvent?.usage?.total_tokens === 'number' ? finalEvent.usage.total_tokens : undefined;
  const generationDurationNs = typeof finalEvent?.eval_duration === 'number' ? finalEvent.eval_duration : undefined;
  const generationMs = nanosecondsToMilliseconds(generationDurationNs);
  return {
    content,
    thinkingPresent,
    suspiciousStop,
    completed: finalEvent?.done === true,
    ...(finalEvent?.provider_status ? { providerStatus: finalEvent.provider_status } : {}),
    ...(finalEvent?.done_reason ? { doneReason: finalEvent.done_reason } : {}),
    ...(promptTokens !== undefined ? { promptTokens } : {}),
    ...(cachedPromptTokens !== undefined ? { cachedPromptTokens } : {}),
    ...(generatedTokens !== undefined ? { generatedTokens } : {}),
    ...(reportedTotalTokens !== undefined ? { totalTokens: reportedTotalTokens } : promptTokens !== undefined && generatedTokens !== undefined ? { totalTokens: promptTokens + generatedTokens } : {}),
    ...(typeof finalEvent?.prompt_eval_duration === 'number' ? { promptEvaluationMs: nanosecondsToMilliseconds(finalEvent.prompt_eval_duration) } : {}),
    ...(generationMs !== undefined ? { generationMs } : {}),
    ...(typeof finalEvent?.total_duration === 'number' && finalEvent.total_duration >= 0 && Number.isFinite(finalEvent.total_duration)
      ? { providerDurationMs: nanosecondsToMilliseconds(finalEvent.total_duration) } : {}),
    ...(typeof finalEvent?.load_duration === 'number' ? { loadMs: nanosecondsToMilliseconds(finalEvent.load_duration) } : {}),
    ...(typeof finalEvent?.tokens_per_second === 'number' ? { tokensPerSecond: finalEvent.tokens_per_second } : {}),
    ...(generatedTokens !== undefined && generationDurationNs !== undefined && generationDurationNs > 0
      ? { tokensPerSecond: Math.round(generatedTokens / (generationDurationNs / 1_000_000_000) * 100) / 100 }
      : {}),
  };
}

function cleanTranscription(raw: string): string {
  return raw.replace(/(?:\r?\n){2,}\s*$/g, '').trimEnd();
}

export { buildTranscriptionPrompt, buildStudentIdentityPrompt, buildTeacherAnnotationPrompt };

interface OllamaTagsResponse {
  models?: Array<{ name?: string; model?: string }>;
}

function diagnosticEndpoint(endpoint: string): string {
  try {
    const parsed = new URL(endpoint);
    parsed.username = '';
    parsed.password = '';
    parsed.search = '';
    parsed.hash = '';
    return parsed.toString().replace(/\/$/, '');
  } catch {
    return '[endpoint non disponible]';
  }
}

function normalizedEndpoint(endpoint: string): string {
  const value = endpoint.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(value)) throw new Error('L’adresse Ollama doit commencer par http:// ou https://.');
  return value;
}

/** Checks that a local Ollama server is reachable and that the selected model is installed.
 * This deliberately uses metadata endpoints only: readiness checks must never load or unload a model.
 */
export async function checkOllamaReady(
  settings: OllamaSettings,
  fetchImpl: typeof fetch = currentFetch,
  signal?: AbortSignal,
): Promise<void> {
  const endpoint = normalizedEndpoint(settings.endpoint);
  const model = settings.model?.trim() || settings.visionModel?.trim() || settings.analysisModel?.trim() || '';
  if (!model) throw new Error(settings.apiCompatible ? 'Renseignez un identifiant de modèle compatible OpenAI.' : 'Choisissez un modèle Ollama.');

  if (settings.apiCompatible) {
    // Chat Completions was previously used as a readiness probe without ANY
    // generation cap, consuming costly reasoning tokens before every test.
    // OpenAI-compatible metadata is the preferred inference-free health check.
    const metadataEndpoint = compatibleEndpoint(endpoint);
    const metadataUrl = metadataEndpoint.endsWith('/v1/chat/completions')
      ? metadataEndpoint.slice(0, -'/chat/completions'.length) + '/models'
      : endpoint.endsWith('/v1') ? endpoint + '/models' : endpoint + '/v1/models';
    let modelsResponse: Response;
    try {
      modelsResponse = await fetchImpl(metadataUrl, annotateNetworkRequest({
        method: 'GET',
        ...(settings.apiKey?.trim() ? { headers: { Authorization: 'Bearer ' + settings.apiKey.trim() } } : {}),
        ...(signal ? { signal } : {}),
      }, 'Vérifier la disponibilité du serveur', 'Métadonnées des modèles OpenAI compatibles'));
    } catch {
      if (signal?.aborted) throw new DOMException('Vérification interrompue.', 'AbortError');
      throw new Error('Serveur compatible OpenAI injoignable sur GET /v1/models. Vérifiez le proxy HTTPS, LM Studio et la connexion réseau.');
    }
    if (modelsResponse.ok) {
      let modelsPayload: unknown;
      try { modelsPayload = await modelsResponse.json(); }
      catch { throw new Error('GET /v1/models a répondu sans JSON lisible. Vérifiez le proxy et la configuration du serveur.'); }
      if (!modelsPayload || typeof modelsPayload !== 'object' || !Array.isArray((modelsPayload as { data?: unknown }).data)) {
        throw new Error('Réponse GET /v1/models invalide : liste des modèles absente.');
      }
      // A successful models listing proves API reachability, NOT that model
      // inference is ready: an unloaded model can still require a cold start.
      return;
    }
    if (![404, 405, 501].includes(modelsResponse.status)) {
      throw new Error('GET /v1/models a échoué (HTTP ' + modelsResponse.status + '). Vérifiez le serveur et son authentification.');
    }
    // Only older compatible servers without /v1/models need a generation
    // fallback. Bound it to one token and explicitly disable reasoning.
    const requestFetch = createOpenAiCompatibleFetch({ endpoint: settings.endpoint, apiKey: settings.apiKey ?? '', repetitionPenaltyParameter: settings.transcriptionPenaltyParameter, frequencyPenalty: settings.transcriptionFrequencyPenalty, omitReasoningParameter: settings.omitReasoningParameter }, fetchImpl);
    let response: Response;
    try {
      response = await requestFetch(`${endpoint}/api/chat`, annotateNetworkRequest({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, stream: false, think: false, options: { num_predict: 1 }, messages: [{ role: 'user', content: MODEL_READINESS_PROBE_PROMPT }] }),
        ...(signal ? { signal } : {}),
      }, 'Vérifier la disponibilité du modèle', `Modèle ${model} · sonde minimale`));
    } catch {
      if (signal?.aborted) throw new DOMException('Vérification interrompue.', 'AbortError');
      throw new Error('Sonde minimale du serveur compatible OpenAI injoignable. Vérifiez son adresse et sa disponibilité.');
    }
    if (!response.ok) throw new Error(`Le serveur compatible OpenAI a refusé la vérification (HTTP ${response.status}). Vérifiez l’URL, le token et le modèle.`);
    return;
  }

  let tagsResponse: Response;
  try {
    tagsResponse = await fetchImpl(`${endpoint}/api/tags`, annotateNetworkRequest(signal ? { signal } : {}, 'Vérifier la disponibilité du modèle', `Recherche du modèle ${model}`));
  } catch {
    throw new Error('Serveur Ollama injoignable. Vérifiez qu’Ollama est démarré et que son adresse est correcte.');
  }
  if (!tagsResponse.ok) throw new Error(`Impossible de consulter les modèles Ollama (HTTP ${tagsResponse.status}). Vérifiez le serveur et ses autorisations CORS.`);
  const tags = await tagsResponse.json() as OllamaTagsResponse;
  const expectedNames = new Set([model, ...(model.includes(':') ? [] : [`${model}:latest`])]);
  const installed = (tags.models ?? []).some((entry) => expectedNames.has(entry.name?.trim() ?? ''));
  if (!installed) throw new Error(`Le modèle « ${model} » n’est pas installé dans Ollama. Téléchargez-le avec ollama pull ${model}.`);

  // /api/show is metadata-only: it must never hold an entire evaluation hostage.
  // A separate promise enforces the deadline even when a custom fetch or proxy ignores abort.
  if (signal?.aborted) throw new DOMException('Traitement interrompu par l’enseignant.', 'AbortError');
  const showController = new AbortController();
  let rejectPending!: (error: Error) => void;
  const stopped = new Promise<never>((_resolve, reject) => { rejectPending = reject; });
  const relayAbort = () => {
    showController.abort();
    rejectPending(new DOMException('Traitement interrompu par l’enseignant.', 'AbortError'));
  };
  signal?.addEventListener('abort', relayAbort, { once: true });
  let timedOut = false;
  const timeoutId = setTimeout(() => {
    timedOut = true;
    showController.abort();
    rejectPending(new Error('Délai de vérification des métadonnées dépassé.'));
  }, 15_000);
  let showResponse: Response;
  try {
    showResponse = await Promise.race([
      fetchImpl(`${endpoint}/api/show`, annotateNetworkRequest({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model }),
        signal: showController.signal,
      }, 'Vérifier la disponibilité du modèle', `Vérification des métadonnées de ${model}`)),
      stopped,
    ]);
  } catch {
    if (timedOut) {
      throw new Error(`La vérification des métadonnées du modèle « ${model} » (/api/show) a dépassé 15 secondes. Ollama semble occupé ou bloqué ; vérifiez « ollama ps », puis relancez le test.`);
    }
    if (signal?.aborted) throw new DOMException('Traitement interrompu par l’enseignant.', 'AbortError');
    throw new Error(`Le modèle « ${model} » est installé, mais Ollama ne répond pas à /api/show.`);
  } finally {
    clearTimeout(timeoutId);
    signal?.removeEventListener('abort', relayAbort);
  }
  if (!showResponse.ok) throw new Error(`Ollama ne peut pas charger les métadonnées du modèle « ${model} » (HTTP ${showResponse.status}).`);
}

/** Explicitly unload a local model before handing the machine back to foreground work. */
export async function unloadOllamaModel(settings: OllamaSettings, model: string, fetchImpl: typeof fetch = currentFetch): Promise<void> {
  if (settings.apiCompatible) return;
  const response = await fetchImpl(`${normalizedEndpoint(settings.endpoint)}/api/generate`, annotateNetworkRequest({
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, prompt: '', stream: false, keep_alive: 0 }),
  }, 'Libérer le modèle en mémoire', `Modèle ${model}`));
  if (!response.ok) throw new Error(`Impossible de libérer le modèle ${model} (HTTP ${response.status}).`);
}

/** Load one local model in the background and keep it warm briefly for the next copy. */
export async function prewarmOllamaModel(settings: OllamaSettings, model: string, fetchImpl: typeof fetch = currentFetch, signal?: AbortSignal): Promise<void> {
  if (settings.apiCompatible) return;
  const endpoint = normalizedEndpoint(settings.endpoint);
  const response = await fetchImpl(`${endpoint}/api/chat`, annotateNetworkRequest({
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      stream: false,
      think: false,
      keep_alive: '5m',
      messages: [{ role: 'user', content: MODEL_READINESS_PROBE_PROMPT }],
      options: { num_predict: 1 },
    }),
    ...(signal ? { signal } : {}),
  }, 'Précharger le modèle de lecture', `Modèle ${model}`));
  if (!response.ok) throw new Error(`Le préchauffage du modèle de lecture a échoué (HTTP ${response.status}).`);
  const data = await response.json() as OllamaChatResponse;
  if (data.error) throw new Error('Le modèle de lecture n’a pas pu être préchargé.');
}

export async function listOllamaModels(endpoint: string, fetchImpl: typeof fetch = currentFetch, signal?: AbortSignal): Promise<OllamaModel[]> {
  // The browser may leave a local-network permission request pending, particularly
  // when an HTTPS PWA tries to contact localhost. Never leave the button spinning forever.
  const controller = new AbortController();
  const cancel = () => controller.abort(signal?.reason);
  signal?.throwIfAborted();
  signal?.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetchImpl(`${normalizedEndpoint(endpoint)}/api/tags`, annotateNetworkRequest({ signal: controller.signal }, 'Lister les modèles disponibles', 'Serveur Ollama configuré'));
    if (!response.ok) throw new Error(`Connexion Ollama impossible (HTTP ${response.status}). Vérifiez Ollama et ses autorisations CORS.`);
    const data = await response.json() as OllamaTagsResponse | null;
    if (!Array.isArray(data?.models)) throw new Error('Réponse du catalogue Ollama invalide.');
    const names = new Set(data.models.map(entry => entry?.name || entry?.model)
      .filter((name): name is string => typeof name === 'string' && Boolean(name.trim())));
    return [...names].map(name => ({ name }));
  } catch (cause) {
    signal?.throwIfAborted();
    if (controller.signal.aborted) {
      throw new Error('Le test a dépassé 15 secondes. Le navigateur attend peut-être une autorisation d’accès au réseau local, ou Ollama ne répond pas.');
    }
    throw cause;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}

/** Browser-side adapter: sends requests only to the endpoint explicitly configured by the teacher. */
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
      const rubricCriterionIds = (() => {
        try {
          const parsed = JSON.parse(request.rubric) as { criteria?: Array<{ id?: unknown }> };
          return (parsed.criteria ?? []).flatMap((criterion) => typeof criterion.id === 'string' ? [criterion.id] : []);
        } catch { return []; }
      })();
      const rubricCriteriaForSchema: RubricCriterion[] = (() => {
        try {
          const parsed = JSON.parse(request.rubric) as { criteria?: unknown[] };
          return (parsed.criteria ?? []).filter((criterion): criterion is RubricCriterion =>
            typeof criterion === 'object' && criterion !== null &&
            'id' in criterion && typeof criterion.id === 'string' &&
            'maxPoints' in criterion && typeof criterion.maxPoints === 'number',
          );
        } catch { return []; }
      })();
      const identitySchema = {
        type: 'object', additionalProperties: false,
        required: ['firstName', 'lastName', 'studentNumber', 'confidence'],
        properties: { firstName: { type: ['string', 'null'] }, lastName: { type: ['string', 'null'] }, studentNumber: { type: ['string', 'null'] }, confidence: { type: 'string', enum: ['low', 'medium', 'high'] } },
      };
      const annotationSchema = {
        type: 'object', additionalProperties: false,
        required: ['studentTranscription', 'annotations'],
        properties: {
          studentTranscription: { type: 'string' },
          annotations: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['text', 'kind', 'color', 'location', 'confidence'], properties: {
            text: { type: 'string' }, kind: { type: 'string', enum: ['comment', 'correction', 'score', 'mark', 'unknown'] },
            color: { type: 'string' }, location: { type: 'string' }, confidence: { type: 'string', enum: ['low', 'medium', 'high'] }, points: { type: ['number', 'null'] },
          } } },
        },
      };
      const criterionSchema = {
        type: 'object', additionalProperties: false,
        required: ['criterionId', 'points', 'rationale', 'evidence', 'confidence', 'annotationSuggestion'],
        properties: {
          criterionId: { type: 'string', ...(rubricCriterionIds.length ? { enum: rubricCriterionIds } : {}) }, points: { type: 'number' },
          rationale: { type: 'string' }, evidence: { type: 'string' }, confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
          annotationSuggestion: { type: 'string' }, pageNumber: { type: ['integer', 'null'], minimum: 1 }, questionForTeacher: { type: 'string' },
          subcriteria: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['subcriterionId', 'points', 'evidence', 'rationale'], properties: { subcriterionId: { type: 'string' }, points: { type: 'number', minimum: 0 }, evidence: { type: 'string' }, rationale: { type: 'string' } } } },
        },
      };
      const completeCriterionSchemas = rubricCriteriaForSchema.map((criterion) => {
        const subcriteria = getRubricSubcriteria(criterion);
        return {
          ...criterionSchema,
          required: subcriteria.length > 0 ? [...criterionSchema.required, 'subcriteria'] : criterionSchema.required,
          properties: {
            ...criterionSchema.properties,
            criterionId: { type: 'string', enum: [criterion.id] },
            points: { type: 'number', minimum: 0, maximum: criterion.maxPoints },
            ...(subcriteria.length > 0 ? {
              subcriteria: {
                type: 'array',
                minItems: subcriteria.length,
                maxItems: subcriteria.length,
                items: {
                  anyOf: subcriteria.map((subcriterion) => ({
                    type: 'object',
                    additionalProperties: false,
                    required: ['subcriterionId', 'points', 'evidence', 'rationale'],
                    properties: {
                      subcriterionId: { type: 'string', enum: [subcriterion.id] },
                      points: { type: 'number', minimum: 0, maximum: subcriterion.maxPoints },
                      evidence: { type: 'string' }, rationale: { type: 'string' },
                    },
                  })),
                },
              },
            } : {}),
          },
        };
      });
      const gradingSchema = {
        type: 'object', additionalProperties: false,
        required: ['summary', 'criteria', 'questionsForTeacher', 'finalScore'],
        properties: {
          summary: { type: 'string' },
          criteria: {
            type: 'array',
            ...(rubricCriterionIds.length ? { minItems: rubricCriterionIds.length, maxItems: rubricCriterionIds.length } : {}),
            ...(completeCriterionSchemas.length > 0 ? { items: { anyOf: completeCriterionSchemas } } : { items: criterionSchema }),
          },
          questionsForTeacher: { type: 'array', items: { type: 'string' } },
          finalScore: { type: 'number' },
        },
      };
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
      async function sendStream(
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
          else lastGradingCall = call;
        }
        const setMetrics = (metrics: Omit<DiagnosticModelResult, 'raw'>) => {
          if (tracking?.onMetrics) tracking.onMetrics(metrics);
          else lastDiagnosticMetrics = metrics;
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
            body: turnChat ? undefined : JSON.stringify(requestBody),
            signal: requestAbortController.signal,
            ...(settings.textCriteriaExecution?.sharedContext || settings.hybridVisualChoice || request.syntheticDiagramExperiment || request.localSharedDiagramContext ? { redirect: 'error' as const, credentials: 'omit' as const } : {}),
          }, request.diagramCriterionLabel
            ? (sharedParent ? 'Branche fille · ' : '') + intent + ' · ' + request.diagramCriterionLabel + (request.diagramCriterionAttempt ? ` · tentative ${request.diagramCriterionAttempt}/${MAX_DIAGRAM_CRITERION_ATTEMPTS}` : '')
            : (textParent ? 'Branche fille · ' : '') + intent, `Modèle ${model} · ${context}`, call);
          response = turnChat && turnUsesResponses
            ? await sendLmStudioZoomDiagramTurn(endpoint, settings.apiKey ?? '', turnChat,
                { ...requestBody, contextRole: textParent ? 'child' : sharedParent ? inspectedResponseId ? 'continuation' : 'child' : undefined, onRound: request.onResponsesRound,
                  onVisualConclusion: outcome => {
                    if (outcome.noCropAfterInspection) unverifiedInspection = true;
                    if (call && outcome.rejected > 0) call.rejectedZooms = outcome.rejected;
                  },
                  schedule: request.scheduleAiCall, scheduledKind: kind, scheduledAttempt: request.diagramCriterionAttempt,
                  roundKind: tracking?.promptId?.includes('repair') ? 'repair' : 'generation', traceResponses: settings.traceResponses || stableTurn, criterionLabel: request.diagramCriterionLabel, zoomBudget: settings.smartZoomBudget, omitReasoningParameter: settings.omitReasoningParameter },
                originalDiagramImages ?? [], init, fetchImpl, payload => activeRequestPayloads?.push(payload), undefined, turnZoom)
            : turnChat
              ? await sendLmStudioDiagramTurn(endpoint, settings.apiKey ?? '', turnChat, { ...requestBody, omitReasoningParameter: settings.omitReasoningParameter, contextLength: settings.contextLength }, init, fetchImpl, payload => activeRequestPayloads?.push(payload))
              : await createProviderFetch(activeRequestPayloads)(`${endpoint}/api/chat`, init);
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
          const result = await readOllamaStream(response, (chunk) => {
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
          });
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
      }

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


import { validateRubric, type Rubric } from '../../domain/rubric.ts';
import type { ImportedRubric, RubricImportProgress } from '../../ports/correctionWorkspace.ts';

function rubricSlug(value: string, index: number): string {
  const slug = value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return slug.slice(0, 100).replace(/-$/, '') || `critere-${index + 1}`;
}

/** Read each page, then structure the transcriptions with a JSON schema; no provider fallback. */
export async function importRubricImageWithOllama(
  inputImages: ImageInput[] | ImageInput,
  settings: OllamaSettings,
  fetchImpl: typeof fetch = currentFetch,
  onProgress?: (progress: RubricImportProgress) => void,
  signal?: AbortSignal,
): Promise<ImportedRubric> {
  const endpoint = normalizedEndpoint(settings.endpoint);
  const requestFetch = settings.apiCompatible
    ? createOpenAiCompatibleFetch({ endpoint: settings.endpoint, apiKey: settings.apiKey ?? '', repetitionPenaltyParameter: settings.transcriptionPenaltyParameter, frequencyPenalty: settings.transcriptionFrequencyPenalty, omitReasoningParameter: settings.omitReasoningParameter }, fetchImpl)
    : fetchImpl;
  const visionModel = settings.visionModel?.trim() || settings.model?.trim() || '';
  const analysisModel = settings.analysisModel?.trim();
  const images = Array.isArray(inputImages) ? inputImages : [inputImages];
  if (images.length === 0) throw new Error('Aucune page du barème n’a pu être préparée.');
  if (!visionModel) throw new Error('Choisissez un modèle de vision Ollama pour lire le barème.');
  if (!analysisModel) throw new Error('Choisissez un modèle d’analyse Ollama pour structurer le barème.');
  if (images.some((image) => !image.base64 || !/^image\/(jpeg|png|webp)$/i.test(image.mimeType))) {
    throw new Error('L’import IA du barème attend des pages JPEG, PNG ou WebP.');
  }

  // Phase 1: the vision model transcribes each page faithfully. Keep pages separate
  // so page order and question numbering are not accidentally inferred from one image.
  const transcriptions: string[] = [];
  for (const [index, image] of images.entries()) {
    if (signal?.aborted) throw new Error('Import du barème interrompu par l’enseignant.');
    const page = index + 1;
    onProgress?.({
      stage: 'sending',
      page,
      totalPages: images.length,
      message: `Envoi de la page ${page} sur ${images.length} au modèle de vision « ${visionModel} »…`,
    });
    const visionStartedAt = Date.now();
    let response: Response;
    try {
      response = await requestFetch(`${endpoint}/api/chat`, annotateNetworkRequest({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({
          model: visionModel,
          stream: true,
          think: false,
          options: {
            temperature: 0,
            num_predict: Math.min(2048, Math.max(128, Math.floor(settings.transcriptionTokenLimit ?? 2048))),
            stop: ['\n\n\n\n'],
            repeat_penalty: settings.transcriptionRepeatPenalty ?? 1.05,
          },
          messages: [{
            role: 'user',
            content: buildRubricPageTranscriptionPrompt(page, images.length, image.fileName),
            images: [settings.apiCompatible ? `data:${image.mimeType};base64,${image.base64}` : image.base64],
          }],
        }),
      }, 'Lire et transcrire une page du barème', `${image.fileName ?? 'Barème'} · page ${page}/${images.length}`));
    } catch (cause) {
      if (signal?.aborted) throw new Error('Import du barème interrompu par l’enseignant.');
      const detail = cause instanceof Error ? cause.message : 'erreur réseau inconnue';
      throw new Error(`Impossible de joindre le modèle de vision Ollama pour lire la page ${page}. Détail : ${detail}`);
    }
    onProgress?.({ stage: 'vision-reading', page, totalPages: images.length, message: `Lecture de la page ${page} par le modèle de vision…` });
    if (!response.ok) throw new Error(`Le modèle de vision a refusé la page ${page} (HTTP ${response.status}).`);
    let rawTranscription = '';
    const streamed = await readOllamaStream(response, (chunk) => {
      rawTranscription += chunk;
      return hasTranscriptionDrift(rawTranscription);
    });
    rawTranscription = streamed.content;
    const transcription = cleanTranscription(rawTranscription);
    if (!transcription) throw new Error(`Le modèle de vision n’a retourné aucune transcription pour la page ${page}.`);
    const doubtful = streamed.suspiciousStop || streamed.doneReason === 'length' || /(?:\r?\n){4}$/.test(rawTranscription);
    transcriptions.push(` ${transcription}${doubtful ? ' [LECTURE DOUTEUSE : transcription possiblement interrompue par une longue zone blanche ou la limite de génération]' : ''}`.trim());
    onProgress?.({
      stage: 'vision-reading',
      page,
      totalPages: images.length,
      message: `Transcription visuelle reçue pour la page ${page} sur ${images.length}.`,
      rawResponse: transcription,
      rawResponseStage: 'vision',
      diagnosticRun: {
        kind: 'vision',
        ...promptTrace('vision.rubric-transcription'),
        model: visionModel,
        elapsedMs: Math.max(0, Date.now() - visionStartedAt),
        raw: transcription,
        ...(streamed.promptTokens !== undefined ? { promptTokens: streamed.promptTokens } : {}),
        ...(streamed.generatedTokens !== undefined ? { generatedTokens: streamed.generatedTokens } : {}),
        ...(streamed.totalTokens !== undefined ? { totalTokens: streamed.totalTokens } : {}),
        ...(streamed.doneReason ? { doneReason: streamed.doneReason } : {}),
      },
    });
    onProgress?.({ stage: 'page-complete', page, totalPages: images.length, message: `Lecture de la page ${page} sur ${images.length} terminée.` });
  }

  if (signal?.aborted) throw new Error('Import du barème interrompu par l’enseignant.');

  // Phase 2: structure bounded transcription chunks sequentially, then consolidate them.
  const chunks = splitRubricTranscriptions(transcriptions);
  if (chunks.length === 0) throw new Error('Aucun texte exploitable n’a été transcrit depuis le barème.');
  const fileName = images[0]?.fileName?.replace(/ · page \d+$/, '') ?? 'barème';
  const decimalPoints = { type: 'string', pattern: RUBRIC_POINTS_DECIMAL_PATTERN };
  const subcriterionSchema = {
    type: 'object',
    properties: {
      title: { type: 'string' },
      description: { type: 'string' },
      questionNumber: { type: ['string', 'null'] },
      maxPoints: decimalPoints,
    },
    required: ['title', 'description', 'questionNumber', 'maxPoints'],
    additionalProperties: false,
  };
  const schema = {
    type: 'object',
    properties: {
      title: { type: 'string' },
      criteria: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            description: { type: 'string' },
            questionNumber: { type: ['string', 'null'] },
            maxPoints: { anyOf: [decimalPoints, { type: 'null' }] },
            subcriteria: { type: 'array', items: subcriterionSchema },
          },
          required: ['title', 'description', 'questionNumber', 'maxPoints', 'subcriteria'],
          additionalProperties: false,
        },
      },
    },
    required: ['title', 'criteria'],
    additionalProperties: false,
  };
  let analysisRequestCount = 0;
  const recoveryWarnings: string[] = [];
  const runStructuringRequest = async (mode: 'extract' | 'merge', source: string, ollamaOutputTokens: number): Promise<string> => {
    if (signal?.aborted) throw new Error('Import du barème interrompu par l’enseignant.');
    analysisRequestCount += 1;
    const requestNumber = analysisRequestCount;
    const analysisStartedAt = Date.now();
    onProgress?.({
      stage: 'structuring',
      page: images.length,
      totalPages: images.length,
      message: mode === 'extract'
        ? `Structuration du bloc ${requestNumber} sur ${chunks.length}…`
        : `Consolidation des critères (étape ${requestNumber})…`,
    });
    let response: Response;
    try {
      response = await requestFetch(`${endpoint}/api/chat`, annotateNetworkRequest({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({
          model: analysisModel,
          stream: false,
          think: settings.thinking ? (settings.thinkingLevel ?? true) : false,
          // The old compact budgets protect native Ollama configurations with small
          // context windows. Compatible servers (e.g. LM Studio) own their budget.
          options: settings.apiCompatible ? { temperature: 0 } : { temperature: 0, num_predict: ollamaOutputTokens },
          format: schema,
          messages: [{
            role: 'user',
            content: buildRubricStructuringPrompt(mode, source, fileName),
          }],
        }),
      }, mode === 'extract' ? 'Structurer le barème transcrit' : 'Consolider les critères du barème', `${fileName} · bloc ${requestNumber}/${chunks.length}`));
    } catch (cause) {
      if (signal?.aborted) throw new Error('Import du barème interrompu par l’enseignant.');
      const detail = cause instanceof Error ? cause.message : 'erreur réseau inconnue';
      const safeDetail = detail.replace(/(?:Bearer\s+)[^\s"']+/gi, 'Bearer [masqué]').slice(0, 500);
      onProgress?.({
        stage: 'error',
        page: images.length,
        totalPages: images.length,
        message: `Échec de l’appel au modèle d’analyse : ${safeDetail}`,
        rawResponse: safeDetail,
        rawResponseStage: 'analysis',
        diagnosticRun: { kind: 'model', ...promptTrace('rubric.structuring'), model: analysisModel, elapsedMs: Math.max(0, Date.now() - analysisStartedAt), raw: safeDetail, error: safeDetail, doneReason: 'network_error' },
      });
      throw new Error(`Impossible de joindre le modèle d’analyse pour structurer le barème. Détail : ${safeDetail}`);
    }
    if (!response.ok) {
      let detail = '';
      try {
        const errorPayload = await response.clone().json() as { error?: { message?: string } | string; message?: string; detail?: string };
        detail = typeof errorPayload.error === 'string' ? errorPayload.error : errorPayload.error?.message ?? errorPayload.message ?? errorPayload.detail ?? '';
      } catch {
        try { detail = (await response.clone().text()).slice(0, 500); } catch { /* No readable provider detail. */ }
      }
      const safeDetail = detail.replace(/(?:Bearer\s+)[^\s"']+/gi, 'Bearer [masqué]').trim().slice(0, 500);
      const failureMessage = `HTTP ${response.status}${safeDetail ? ` : ${safeDetail}` : ' : réponse d’erreur sans détail fourni par le serveur'}`;
      onProgress?.({
        stage: 'error',
        page: images.length,
        totalPages: images.length,
        message: `Échec de l’appel au modèle d’analyse : ${failureMessage}`,
        rawResponse: safeDetail || failureMessage,
        rawResponseStage: 'analysis',
        diagnosticRun: { kind: 'model', ...promptTrace('rubric.structuring'), model: analysisModel, elapsedMs: Math.max(0, Date.now() - analysisStartedAt), raw: safeDetail || failureMessage, error: failureMessage, doneReason: `http_${response.status}` },
      });
      throw new Error(`Le modèle d’analyse a refusé de structurer le barème (${failureMessage}).`);
    }
    const payload = await response.json() as OllamaChatResponse;
    if (payload.error) throw new Error('Le modèle d’analyse a signalé une erreur pendant la structuration du barème.');
    const result = payload.message?.content?.trim() ?? '';
    const trace = {
      kind: 'model' as const,
      ...promptTrace('rubric.structuring'),
      model: analysisModel,
      elapsedMs: Math.max(0, Date.now() - analysisStartedAt),
      raw: result,
      ...(payload.usage?.prompt_tokens !== undefined ? { promptTokens: payload.usage.prompt_tokens } : {}),
      ...(payload.usage?.completion_tokens !== undefined ? { generatedTokens: payload.usage.completion_tokens } : {}),
      ...(payload.usage?.total_tokens !== undefined ? { totalTokens: payload.usage.total_tokens } : {}),
      ...(payload.done_reason ? { doneReason: payload.done_reason } : {}),
    };
    if (hasRunawayRubricDecimal(result)) {
      const message = 'Le modèle d’analyse a répété des zéros dans un nombre de points. Le barème précédent est conservé. Relancez l’import.';
      onProgress?.({ stage: 'error', page: images.length, totalPages: images.length, message,
        rawResponse: result, rawResponseStage: 'analysis', diagnosticRun: { ...trace, doneReason: 'invalid_decimal', error: message } });
      throw new Error(message);
    }
    if (payload.done_reason === 'length') {
      onProgress?.({ stage: 'response', page: images.length, totalPages: images.length, message: 'Réponse du modèle d’analyse interrompue par la limite de génération.', rawResponse: result, rawResponseStage: 'analysis', diagnosticRun: trace });
      const limit = settings.apiCompatible ? 'du serveur IA' : `(${ollamaOutputTokens} tokens)`;
      throw new Error(`La structuration du barème a été interrompue : la limite de génération ${limit} a été atteinte. Réduisez le document à importer ou augmentez la sortie autorisée par le serveur.`);
    }
    onProgress?.({ stage: 'response', page: images.length, totalPages: images.length, message: 'Réponse reçue du modèle d’analyse. Vérification du JSON et des critères…' });
    onProgress?.({
      stage: 'parsing',
      page: images.length,
      totalPages: images.length,
      message: mode === 'extract' ? `Bloc ${requestNumber} structuré ; vérification du JSON…` : 'Consolidation reçue ; vérification du JSON…',
      rawResponse: result,
      rawResponseStage: 'analysis',
      diagnosticRun: trace,
    });
    if (!result) throw new Error('Le modèle d’analyse n’a retourné aucun barème structuré.');
    const recovered = recoverRubricResponse(result, fileName);
    recoveryWarnings.push(...recovered.warnings);
    return JSON.stringify({ title: recovered.title, criteria: recovered.criteria });
  };

  const partialRubrics: string[] = [];
  for (const chunk of chunks) {
    const source = formatRubricTranscriptionChunk(chunk);
    partialRubrics.push(await runStructuringRequest(
      'extract',
      source,
      chunks.length === 1 ? RUBRIC_STRUCTURING_MAX_OUTPUT_TOKENS : RUBRIC_STRUCTURING_CHUNK_OUTPUT_TOKENS,
    ));
  }

  let currentLevel = partialRubrics;
  while (currentLevel.length > 1) {
    const nextLevel: string[] = [];
    for (let index = 0; index < currentLevel.length; index += 2) {
      if (index + 1 >= currentLevel.length) {
        nextLevel.push(currentLevel[index]);
        continue;
      }
      const isFinalMerge = currentLevel.length === 2;
      nextLevel.push(await runStructuringRequest(
        'merge',
        [`<partial_rubric_1>\n${currentLevel[index]}\n</partial_rubric_1>`, `<partial_rubric_2>\n${currentLevel[index + 1]}\n</partial_rubric_2>`].join('\n\n'),
        isFinalMerge ? RUBRIC_STRUCTURING_MAX_OUTPUT_TOKENS : RUBRIC_STRUCTURING_CHUNK_OUTPUT_TOKENS,
      ));
    }
    currentLevel = nextLevel;
  }
  const content = currentLevel[0];
  const recovered = recoverRubricResponse(content, fileName);
  recoveryWarnings.push(...recovered.warnings);
  const seenIds = new Set<string>();
  const criteria: RubricCriterion[] = restoreExplicitRubricGroups(recovered.criteria, transcriptions).map((criterion, index) => {
    const baseId = rubricSlug(criterion.title.trim(), index);
    let id = baseId;
    let suffix = 2;
    while (seenIds.has(id)) { id = `${baseId}-${suffix}`; suffix += 1; }
    seenIds.add(id);
    const subcriteria = criterion.subcriteria?.map((child, childIndex) => ({
      ...child, id: `${id}-subcriterion-${childIndex + 1}`,
    }));
    return {
      id,
      title: criterion.title.trim(),
      description: criterion.description.trim(),
      maxPoints: criterion.maxPoints ?? sumGradeScores((subcriteria ?? []).map(child => child.maxPoints)),
      ...(criterion.questionNumber ? { questionNumber: criterion.questionNumber } : {}),
      ...(subcriteria?.length ? { subcriteria } : {}),
    };
  });
  const rubric: Rubric = { title: recovered.title, criteria };
  const validation = validateRubric(rubric);
  if (!validation.valid) throw new Error(`Le barème extrait doit être vérifié : ${validation.errors.join(' ')}`);
  onProgress?.({ stage: 'complete', page: images.length, totalPages: images.length, message: `Barème structuré : ${criteria.length} critère(s) à vérifier dans l’éditeur.` });
  return {
    rubric,
    warnings: [
      `Barème lu par le modèle de vision local « ${visionModel} », puis structuré par le modèle d’analyse local « ${analysisModel} ».`,
      'Vérifiez chaque intitulé, description, sous-critère et maximum de points sur les pages originales avant utilisation.',
      ...new Set(recoveryWarnings),
    ],
  };
}
