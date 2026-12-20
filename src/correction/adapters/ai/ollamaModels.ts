import { MODEL_READINESS_PROBE_PROMPT } from '../../../shared/adapters/ai/prompts/modelProbePrompt.ts';
import type { OllamaModel, OllamaSettings } from '../../ports/aiProvider.ts';
import { compatibleEndpoint } from '../../../shared/adapters/ai/lmStudioDiagramChat.ts';
import { createOpenAiCompatibleFetch } from '../../../shared/adapters/ai/openAiCompatibleTransport.ts';
import { currentFetch } from '../../../shared/adapters/ai/currentFetch.ts';
import { annotateNetworkRequest } from '../../../shared/ports/networkRequestMetadata.ts';
import { type OllamaChatResponse } from './ollamaStream.ts';

interface OllamaTagsResponse {
  models?: Array<{ name?: string; model?: string }>;
}

export function diagnosticEndpoint(endpoint: string): string {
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

export function normalizedEndpoint(endpoint: string): string {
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
