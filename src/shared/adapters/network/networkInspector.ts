import type { AiWave } from '../../domain/aiCallScheduling.ts';
import { subscribeGradingDiagnostics } from '../../ports/gradingDiagnostics.ts';
import { clearGradingHistory, releaseGradingHistory, findGradingTarget, recordGradingCall, recordGradingTarget } from './gradingHistory.ts';
import { isTokenCount } from '../../domain/responsesOutput.ts';
import { getNetworkRequestMetadata, getSessionNetworkRequest } from '../../ports/networkRequestMetadata.ts';
import { isOllamaInferenceRequest, readOllamaNativeTimings } from '../../domain/ollamaTimings.ts';
import { OllamaThinkingStream } from '../../domain/ollamaThinkingStream.ts';
import { isLmStudioChat, isOpenAiCompletionRequest, isOpenAiResponsesRequest, OpenAiCompletionStream } from '../../domain/openAiCompletionStream.ts';

import type { NetworkRequestRecord } from '../../ports/networkInspection.ts';
export type { NetworkRequestRecord, NetworkRequestState } from '../../ports/networkInspection.ts';

const STORAGE_KEY = 'companion-correcteur:network-inspector:v1';
const CAPTURE_KEY = 'companion-correcteur:network-capture:v1';
let stopCapture: (() => void) | undefined;
let captureFetch: typeof window.fetch | undefined;
let baseFetch: typeof window.fetch | undefined;

export function isNetworkCaptureEnabled(): boolean {
  return stopCapture !== undefined;
}

function enableCapture(): void {
  if (stopCapture || !baseFetch) return;
  const observer = observeNetwork(baseFetch);
  captureFetch = observer.fetch;
  stopCapture = observer.stop;
}

export function initializeNetworkCapture(): void {
  if (baseFetch) return;
  const nativeFetch = window.fetch;
  baseFetch = nativeFetch;
  // Stable beneath later adapters (e.g. the teacher's local-memory prompt bridge).
  // Off means direct dispatch: no observer, JSON parsing, response clone or listener.
  window.fetch = (input, init) => captureFetch
    ? captureFetch(input, init)
    : nativeFetch.call(window, input, init);
  try { if (window.localStorage.getItem(CAPTURE_KEY) === 'true') enableCapture(); } catch { /* Opt-in only. */ }
}

export function setNetworkCaptureEnabled(enabled: boolean): boolean {
  if (enabled) enableCapture();
  if (!enabled && stopCapture) {
    captureFetch = undefined;
    stopCapture();
    stopCapture = undefined;
    liveRecords = [];
    recentAiWaves = [];
    initialized = false;
    storageWarning = null;
    releaseGradingHistory();
  }
  let saved = true;
  try { window.localStorage.setItem(CAPTURE_KEY, String(enabled)); } catch { saved = false; }
  publish(false);
  return saved;
}

const EVENT_NAME = 'companion-correcteur:network-inspector:update';
const MAX_RECORDS = 100;
const MAX_BODY_LENGTH = 20_000;
const PERSISTED_BODY_LENGTH = 4_000;
const MAX_STORAGE_BYTES = 1_500_000;
const SENSITIVE_KEY = /authorization|api[-_]?key|token|secret|password|base64|image|content[-_]?encoding|cookie|credentials/i;

let liveRecords: NetworkRequestRecord[] = [];
let storageWarning: string | null = null;
let initialized = false;

function truncate(value: string, limit = MAX_BODY_LENGTH): string {
  const suffix = '\n… contenu tronqué dans l’inspecteur';
  return value.length > limit ? `${value.slice(0, Math.max(0, limit - suffix.length))}${suffix}` : value;
}

function truncateThinkingTail(value: string, limit: number): string {
  const prefix = '… début du raisonnement masqué ; derniers caractères conservés :\n';
  return value.length > limit ? prefix + value.slice(-(limit - prefix.length)) : value;
}

function sanitizeValue(value: unknown, key = ''): unknown {
  // Only these exact numerical settings are public. Credentials with similar names stay hidden.
  if ((key === 'max_output_tokens' || key === 'max_completion_tokens' || key === 'max_tokens') &&
    isTokenCount(value)) return value;
  if (SENSITIVE_KEY.test(key)) return '[masqué]';
  if (typeof value === 'string') {
    if (/^data:[^,]*;base64,/i.test(value) || value.length > 20_000 && /^[A-Za-z0-9+/=\s]+$/.test(value)) return '[données binaires masquées]';
    return value.length > MAX_BODY_LENGTH ? truncate(value) : value;
  }
  if (Array.isArray(value)) return value.map((item) => sanitizeValue(item, key));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([childKey, childValue]) => [childKey, sanitizeValue(childValue, childKey)]));
  return value;
}

export function sanitizeUrl(value: string): string {
  try {
    const url = new URL(value, window.location?.origin ?? 'http://localhost');
    url.username = '';
    url.password = '';
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) if (SENSITIVE_KEY.test(key)) url.searchParams.set(key, '[masqué]');
    return url.toString();
  } catch { return value; }
}

export function sanitizeRequestBody(body: BodyInit | null | undefined): string {
  if (typeof body !== 'string') return body == null ? '' : '[corps non textuel masqué]';
  try { return JSON.stringify(sanitizeValue(JSON.parse(body)), null, 2); }
  catch { return truncate(body); }
}

export function sanitizeHeaders(headers: Headers): Record<string, string> {
  const result: Record<string, string> = {};
  headers.forEach((value, key) => { result[key] = SENSITIVE_KEY.test(key) ? '[masqué]' : value; });
  return result;
}

function readPersistedHistory(): NetworkRequestRecord[] {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = value ? JSON.parse(value) : [];
    return Array.isArray(parsed) ? (parsed as NetworkRequestRecord[]).map((record) => ({ ...record, intent: typeof record.intent === 'string' ? record.intent : 'Intention non renseignée', context: typeof record.context === 'string' ? record.context : '' })) : [];
  } catch { return []; }
}

function initialize(): void {
  if (initialized) return;
  const persisted = readPersistedHistory();
  const interruptedAt = Date.now();
  let interrupted = false;
  liveRecords = persisted.map((record) => {
    if (record.state !== 'pending') return record;
    interrupted = true;
    return {
      ...record,
      state: 'error',
      durationMs: Number.isFinite(Date.parse(record.startedAt)) ? Math.max(0, interruptedAt - Date.parse(record.startedAt)) : record.durationMs,
      error: 'Interrompue : la page a été rechargée',
    };
  });
  initialized = true;
  if (interrupted) persist(liveRecords);
}

function persistedRecords(records: NetworkRequestRecord[]): NetworkRequestRecord[] {
  return records.filter(record => !record.sessionOnly).slice(0, MAX_RECORDS).map(({ normalizedBody: _preview, ...record }) => ({
    ...record,
    requestBody: truncate(record.requestBody, PERSISTED_BODY_LENGTH),
    responseBody: truncate(record.responseBody, PERSISTED_BODY_LENGTH),
    ...(typeof record.thinkingBody === 'string' ? { thinkingBody: truncateThinkingTail(record.thinkingBody, PERSISTED_BODY_LENGTH) } : {}),
    ...(typeof record.messageBody === 'string' ? { messageBody: truncate(record.messageBody, PERSISTED_BODY_LENGTH) } : {}),
  }));
}

function storageBytes(): number {
  try {
    let total = 0;
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index);
      if (key) total += (key.length + (window.localStorage.getItem(key)?.length ?? 0)) * 2;
    }
    return total;
  } catch { return 0; }
}

function persist(records: NetworkRequestRecord[]): void {
  const durable = persistedRecords(records);
  const serialized = JSON.stringify(durable);
  try {
    if (serialized.length * 2 > MAX_STORAGE_BYTES) throw new Error('storage-capacity');
    window.localStorage.setItem(STORAGE_KEY, serialized);
    storageWarning = null;
    return;
  } catch {
    const existing = (() => { try { return window.localStorage.getItem(STORAGE_KEY) ?? ''; } catch { return ''; } })();
    const otherStorageBytes = Math.max(0, storageBytes() - ((STORAGE_KEY.length + existing.length) * 2));
    let retained = Math.floor(durable.length / 2);
    while (retained > 0) {
      const smaller = JSON.stringify(durable.slice(0, retained));
      if (otherStorageBytes + (STORAGE_KEY.length + smaller.length) * 2 <= MAX_STORAGE_BYTES) {
        try {
          window.localStorage.setItem(STORAGE_KEY, smaller);
          storageWarning = 'Historique partiellement enregistré : les requêtes les plus anciennes ont été purgées.';
          return;
        } catch { /* Continue purging older entries before giving up. */ }
      }
      retained = Math.floor(retained / 2);
    }
    try { window.localStorage.removeItem(STORAGE_KEY); } catch { /* Storage may be unavailable. */ }
    storageWarning = 'Historique non enregistré : stockage local plein.';
  }
}

function publish(persistNow = true): void {
  if (persistNow) persist(liveRecords);
  window.dispatchEvent(new CustomEvent(EVENT_NAME));
}

export function loadNetworkHistory(): NetworkRequestRecord[] {
  initialize();
  return liveRecords.map(record => {
    const link = record.gradingLink;
    const target = link && findGradingTarget(link.targetId);
    const call = target?.calls.find(item => item.id === link?.callId && item.networkId === record.id);
    return target ? { ...record, grading: { target, call } } : record;
  });
}

export function getNetworkInspectorStatus(): { storageWarning: string | null; storageBytes: number } {
  initialize();
  return { storageWarning, storageBytes: storageBytes() };
}

let recentAiWaves: (AiWave & { correctionId: string; assignmentId?: string; copyId?: string })[] = [];
export function loadAiWaveHistory() { return recentAiWaves; }

export function clearNetworkHistory(): void {
  recentAiWaves = [];
  clearGradingHistory();
  liveRecords = [];
  initialized = true;
  storageWarning = null;
  try { window.localStorage.removeItem(STORAGE_KEY); } catch { storageWarning = 'Historique non enregistré : stockage local plein.'; }
  publish(false);
}

/** Direct installation for embedders; the application uses the opt-in dispatcher. */
export function installNetworkInspector(): () => void {
  const originalFetch = window.fetch;
  const observer = observeNetwork(originalFetch);
  window.fetch = observer.fetch;
  return () => {
    observer.stop();
    if (window.fetch === observer.fetch) window.fetch = originalFetch;
  };
}

function observeNetwork(originalFetch: typeof window.fetch) {
  initialize();
  let active = true;
  const readers = new Set<ReadableStreamDefaultReader<Uint8Array>>();
  const unsubscribe = subscribeGradingDiagnostics(event => {
    if (event.type === 'wave') {
      const row = { ...event.wave, correctionId: event.correctionId, assignmentId: event.assignmentId, copyId: event.copyId };
      recentAiWaves = [row, ...recentAiWaves.filter(wave =>
        wave.number !== row.number || wave.correctionId !== row.correctionId)].slice(0, MAX_RECORDS);
    } else if (event.type === 'call') {
      recordGradingCall(event.call);
      if (event.normalized && event.call.networkId) {
        liveRecords = liveRecords.map(record => record.id === event.call.networkId
          ? { ...record, normalizedBody: truncate(event.normalized!) } : record);
      }
    } else {
      const previous = findGradingTarget(event.target.targetId);
      if (!previous && event.target.kind === 'copy') return;
      recordGradingTarget({ target: event.target, result: event.result, attempts: event.attempts, calls: previous?.calls ?? [], failure: event.failure, retryStopped: event.retryStopped });
    }
    publish(false);
  });
  const observedFetch: typeof window.fetch = async (input, init) => {
    if (!active) return originalFetch.call(window, input, init);
    const request = input instanceof Request ? input : null;
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? request?.method ?? 'GET').toUpperCase();
    const headers = new Headers(init?.headers ?? request?.headers);
    const id = crypto.randomUUID();
    const startedAt = new Date().toISOString();
    const metadata = getNetworkRequestMetadata(init);
    const session = getSessionNetworkRequest(init);
    const credential = headers.get('authorization')?.replace(/^\S+\s+/u, '');
    const redactSessionText = (value: string) => {
      if (!session) return value;
      const escaped = credential ? JSON.stringify(credential).slice(1, -1) : '';
      const secrets = [...new Set([credential, escaped].filter((item): item is string => Boolean(item)))];
      return secrets.reduce((text, secret) => text.replaceAll(secret, '[masqué]'), value)
        .replace(/data:[^,\s"]*;base64,[A-Za-z0-9+/=]+/gi, '[données binaires masquées]');
    };
    const requestBody = session?.multipartPreview ?? sanitizeRequestBody(init?.body);

    const call = metadata?.gradingCall;
    if (call) {
      // Multiple zoom HTTP requests may belong to one grading call. Only its last
      // HTTP response supplies the final answer and gets its validation verdict.
      call.networkId = id;
      recordGradingCall({ ...call });
    }
    const record: NetworkRequestRecord = {
      id, method, url: sanitizeUrl(url), intent: session?.intent ?? metadata?.intent ?? 'Intention non renseignée', context: metadata?.context ?? '', startedAt, durationMs: null, state: 'pending', status: null, statusText: '',
      ...(call ? { gradingLink: { targetId: call.target.targetId, callId: call.id } } : {}),
      ...(metadata?.smartZoom ? { smartZoom: metadata.smartZoom } : {}),
      ...(session ? { sessionOnly: true as const } : {}),
      requestHeaders: Object.fromEntries(Object.entries(sanitizeHeaders(headers)).map(([key, value]) => [key, redactSessionText(value)])), responseHeaders: {},
      requestBody: session ? truncate(redactSessionText(requestBody)) : requestBody, responseBody: '', error: null,
    };
    liveRecords = [record, ...liveRecords].slice(0, MAX_RECORDS);
    publish(!session);

    const update = (patch: Partial<NetworkRequestRecord>, persistNow = false) => {
      if (!active) return;
      liveRecords = liveRecords.map((item) => item.id === id ? { ...item, ...patch } : item);
      publish(persistNow && !session);
    };

    const responses = isOpenAiResponsesRequest(url);
    let generationBudget: number | undefined;
    if (responses) {
      try {
        const value: unknown = JSON.parse(record.requestBody)?.max_output_tokens;
        if (isTokenCount(value)) generationBudget = value;
      } catch { /* Unknown budget. */ }
    }
    const started = performance.now();
    try {
      const response = await originalFetch.call(window, input, init);
      if (!active) return response;
      const responseHeaders = Object.fromEntries(Object.entries(sanitizeHeaders(response.headers)).map(([key, value]) => [key, redactSessionText(value)]));
      update({ status: response.status, statusText: redactSessionText(response.statusText), generationBudget, responseHeaders, state: response.ok || session ? 'pending' : 'error' });
      if (session) {
        session.complete = ({ body = '', error }) => {
          if (!active) return;
          let safeBody = redactSessionText(body);
          try { safeBody = JSON.stringify(sanitizeValue(JSON.parse(safeBody))); } catch { /* Non-JSON errors are still useful. */ }
          const completion = isOpenAiCompletionRequest(url) ? new OpenAiCompletionStream(false) : null;
          completion?.append(safeBody);
          completion?.finish();
          update({
            responseBody: truncate(safeBody),
            ...(completion ? {
              messageBody: completion.message, messageCharacters: completion.messageCharacters,
              thinkingBody: completion.thinking, thinkingCharacters: completion.thinkingCharacters,
              ...(completion.finishReason ? { finishReason: completion.finishReason } : {}),
            } : {}),
            durationMs: Math.round(performance.now() - started), state: response.ok && !error ? 'success' : 'error',
            error: error ? redactSessionText(error) : null,
          });
        };
        return response;
      }
      if (/^(?:image|audio|video|font)\/|^application\/(?:octet-stream|zip|pdf)(?:;|$)/i.test(response.headers.get('content-type') ?? '')) {
        update({ responseBody: '[réponse binaire masquée]', durationMs: Math.round(performance.now() - started), state: response.ok ? 'success' : 'error' }, true);
        return response;
      }
      const clone = response.clone();
      if (clone.body) {
        void (async () => {
          const reader = clone.body!.getReader();
          readers.add(reader);
          const decoder = new TextDecoder();
          // Streaming Ollama emits many tiny events. Keep a bounded diagnostic preview
          // and the final event for native timings; never rerender for every token.
          let body = '';
          let tail = '';
          let truncated = false;
          // Publish the first streamed packet immediately; throttle only subsequent ones.
          let lastPublishedAt = -Infinity;
          let publishedThinking = false;
          let publishedMessage = false;
          const ollama = isOllamaInferenceRequest(url) ? new OllamaThinkingStream() : null;
          const completion = isOpenAiCompletionRequest(url) || responses || isLmStudioChat(url)
            ? new OpenAiCompletionStream(/text\/event-stream/i.test(response.headers.get('content-type') ?? '') || (!/application\/json/i.test(response.headers.get('content-type') ?? '') && /"stream"\s*:\s*true/.test(record.requestBody)),
              responses ? { expectsJson: metadata?.responsesExpectsJson ?? false, budget: generationBudget } : undefined)
            : null;
          const message = () => ollama?.message ?? completion?.message ?? '';
          const reasoning = () => ollama?.text ?? completion?.thinking ?? '';
          const diagnosticPatch = () => ollama || completion ? {
            thinkingBody: reasoning(),
            thinkingCharacters: ollama?.thinkingCharacters ?? completion?.thinkingCharacters ?? 0,
            messageBody: message(),
            messageCharacters: ollama?.messageCharacters ?? completion?.messageCharacters ?? 0,
            ...(completion?.finishReason ? { finishReason: completion.finishReason } : {}),
            ...(completion?.usage ? { tokenUsage: completion.usage } : {}),
            ...(responses && response.ok && completion?.responsesDiagnostics
              ? { responsesDiagnostics: completion.responsesDiagnostics } : {}),
          } : {};
          const append = (chunk: string) => {
            ollama?.append(chunk);
            completion?.append(chunk);
            tail = (tail + chunk).slice(-5_000);
            const available = Math.max(0, MAX_BODY_LENGTH - body.length);
            body += chunk.slice(0, available);
            if (chunk.length > available) truncated = true;
          };
          const preview = () => truncated ? truncate(body + '…') : body;
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (!active) return;
              if (done) break;
              append(decoder.decode(value, { stream: true }));
              const now = performance.now();
              const firstThinking: boolean = !publishedThinking && Boolean(reasoning());
              const firstMessage: boolean = !publishedMessage && Boolean(message());
              if (now - lastPublishedAt >= 350 || firstThinking || firstMessage) {
                update({ responseBody: preview(), ...diagnosticPatch() });
                publishedThinking = publishedThinking || firstThinking;
                publishedMessage = publishedMessage || firstMessage;
                lastPublishedAt = now;
              }
            }
            append(decoder.decode());
            ollama?.finish();
            completion?.finish();
            update({ responseBody: preview(), ...diagnosticPatch(), durationMs: Math.round(performance.now() - started), state: response.ok ? 'success' : 'error',
              ...(response.ok && isOllamaInferenceRequest(url) ? { providerTimings: readOllamaNativeTimings(tail) ?? readOllamaNativeTimings(body) } : {}),
            }, true);
          } catch (cause) {
            update({ responseBody: body, ...diagnosticPatch(), ...(responses && response.ok ? { responsesDiagnostics: {
              ...completion?.responsesDiagnostics, outcome: 'interrupted',
            } } : {}), durationMs: Math.round(performance.now() - started), state: 'error', error: cause instanceof Error ? cause.message : 'Lecture de la réponse impossible.' }, true);
          } finally {
            readers.delete(reader);
            reader.releaseLock();
          }
        })();
      } else {
        update({ durationMs: Math.round(performance.now() - started), state: response.ok ? 'success' : 'error' }, true);
      }
      return response;
    } catch (cause) {
      // Browser fetch reports a generic AbortError; use the explicit abort
      // reason when available so local model timeouts are not anonymous "ERR".
      const signal = init?.signal ?? request?.signal;
      const reason = signal?.aborted ? signal.reason : null;
      const error = reason instanceof Error && reason.message
        ? reason.message
        : cause instanceof Error ? cause.message : 'Échec réseau.';
      update({ state: 'error', durationMs: Math.round(performance.now() - started), error: redactSessionText(error) }, true);
      throw cause;
    }
  };
  return {
    fetch: observedFetch,
    stop() {
      active = false;
      unsubscribe();
      // Cancel only the cloned branches; the original fetch and grading keep running.
      for (const reader of readers) void reader.cancel().catch(() => undefined);
      readers.clear();
    },
  };
}

export const networkInspectorEvent = EVENT_NAME;
