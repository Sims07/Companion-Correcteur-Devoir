import { copyNetworkRequestMetadata } from '../../ports/networkRequestMetadata.ts';
import { compatibleEndpoint } from './lmStudioDiagramChat.ts';
import { currentFetch } from './currentFetch.ts';

/** Browser-side transport adapter for OpenAI Chat Completions compatible endpoints.
 */
export interface OpenAiCompatibleSettings {
  endpoint: string;
  apiKey: string;
  /** When true, never send reasoning_effort or its fallback dialect. */
  omitReasoningParameter?: boolean;
  repetitionPenaltyParameter?: 'none' | 'frequency_penalty' | 'repeat_penalty';
  frequencyPenalty?: number;
  /** Receives a credential-free, image-redacted preview for local observability. */
  onRequest?: (payload: string) => void;
}

function completionUrl(endpoint: string): string {
  const value = endpoint.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(value)) throw new Error('L’adresse de l’API doit commencer par http:// ou https://.');
  return value.endsWith('/chat/completions') ? value : `${value}/v1/chat/completions`;
}

function openAiMessages(messages: Array<{ role: string; content: string; images?: string[]; imageDetail?: 'low' | 'high' }>, prefix?: string) {
  const turns = messages.map(({ role, content, images, imageDetail }) => {
    if (!images?.length) return { role, content };
    const text = { type: 'text', text: content };
    const photos = images.map(image => ({
      type: 'image_url',
      image_url: { url: image.startsWith('data:') ? image : `data:image/jpeg;base64,${image}`, detail: imageDetail ?? 'high' },
    }));
    return { role, content: prefix ? [...photos, text] : [text, ...photos] };
  });
  return prefix ? [{ role: 'system', content: prefix }, ...turns] : turns;
}

/** Map the provider-independent Thinking choice to best-effort Chat Completions controls. */
function compatibleReasoningEffort(think: boolean | string | undefined): 'none' | 'low' | 'medium' | 'high' | undefined {
  if (think === false || think === 'false' || think === 'off' || think === 'none') return 'none';
  if (think === true || think === 'true' || think === 'on') return 'medium';
  if (think === 'low' || think === 'medium' || think === 'high') return think;
  return undefined;
}

function safeRequestPreview(body: Record<string, unknown>): string {
  const copy = JSON.parse(JSON.stringify(body)) as Record<string, unknown>;
  const messages = copy.messages;
  if (Array.isArray(messages)) {
    for (const message of messages) {
      if (!message || typeof message !== 'object') continue;
      const content = (message as { content?: unknown }).content;
      if (!Array.isArray(content)) continue;
      for (const part of content) {
        if (!part || typeof part !== 'object' || (part as { type?: string }).type !== 'image_url') continue;
        const imageUrl = (part as { image_url?: { url?: string } }).image_url?.url ?? '';
        const mimeType = imageUrl.match(/^data:([^;,]+)/)?.[1] ?? 'image/unknown';
        const base64 = imageUrl.split(',', 2)[1] ?? '';
        (part as { image_url: { url: string } }).image_url.url =
          `[IMAGE REDACTED · ${mimeType} · environ ${Math.floor(base64.length * 3 / 4)} octets]`;
      }
    }
  }
  return JSON.stringify(copy, null, 2);
}

async function providerRejectsParameter(response: Response, parameter: string): Promise<boolean> {
  let detail = '';
  try { detail = await response.clone().text(); } catch { return false; }
  const message = detail.toLowerCase();
  return message.includes(parameter.toLowerCase()) &&
    /(unsupported|unknown|unrecognized|invalid|not supported|not allowed)/i.test(message);
}

/** Compatible fetch passed to the existing provider; credentials never enter request metadata or logs. */
export function createOpenAiCompatibleFetch(settings: OpenAiCompatibleSettings, fetchImpl: typeof fetch = currentFetch): typeof fetch {
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const requestUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (!requestUrl.endsWith('/v1/chat/completions')) return fetchImpl(input, init);
    const source: CompletionRequest = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
    return sendChatCompletion(settings, source, init, fetchImpl);
  };
}

export interface CompletionRequest {
  multimodalPrefix?: string;
  model?: string;
  stream?: boolean;
  messages?: Array<{ role: string; content: string; images?: string[]; imageDetail?: 'low' | 'high' }>;
  think?: boolean | string;
  options?: {
    temperature?: number;
    top_p?: number;
    top_k?: number;
    num_predict?: number;
    stop?: string[];
    repeat_penalty?: number;
    frequency_penalty?: number;
  };
  generation_token_parameter?: 'max_tokens' | 'max_completion_tokens';
  format?: unknown;
}

/** Keep image payloads as objects until the actual network boundary. */
export async function sendChatCompletion(
  settings: OpenAiCompatibleSettings,
  source: CompletionRequest,
  init: RequestInit = {},
  fetchImpl: typeof fetch = currentFetch,
): Promise<Response> {
  const url = completionUrl(compatibleEndpoint(settings.endpoint));
  const reasoningEffort = compatibleReasoningEffort(source.think);
  const body = {
    model: source.model ?? '',
    stream: source.stream ?? false,
    // Put the requested reasoning mode before the potentially huge image and
    // rubric prompt, so it remains immediately visible in local diagnostics.
    ...(reasoningEffort && !settings.omitReasoningParameter ? { reasoning_effort: reasoningEffort } : {}),
    messages: openAiMessages(source.messages ?? [], source.multimodalPrefix),
    ...(source.options?.temperature !== undefined ? { temperature: source.options.temperature } : {}),
    ...(source.options?.top_p !== undefined ? { top_p: source.options.top_p } : {}),
    // top_k is not a standard Chat Completions parameter. Native LM Studio
    // chat and Ollama support it; omit here to avoid a 400 from strict servers.
    ...(source.options?.num_predict !== undefined
      ? source.generation_token_parameter === 'max_completion_tokens'
        ? { max_completion_tokens: source.options.num_predict }
        : { max_tokens: source.options.num_predict }
      : {}),
    ...(source.options?.stop?.length ? { stop: source.options.stop } : {}),
    ...(source.options?.frequency_penalty !== undefined
      ? { frequency_penalty: source.options.frequency_penalty }
      : source.options?.repeat_penalty !== undefined
        ? settings.repetitionPenaltyParameter === 'repeat_penalty'
          ? { repeat_penalty: source.options.repeat_penalty }
          : settings.repetitionPenaltyParameter === 'frequency_penalty'
            ? { frequency_penalty: settings.frequencyPenalty ?? 0 }
            : {}
        : {}),
    ...(source.format === 'json'
      ? { response_format: { type: 'json_object' } }
      : typeof source.format === 'object' && source.format !== null
        ? { response_format: { type: 'json_schema', json_schema: { name: 'structured_response', strict: true, schema: source.format } } }
        : {}),
    ...(source.stream ? { stream_options: { include_usage: true } } : {}),
  };
  const headers = { 'Content-Type': 'application/json', ...(settings.apiKey.trim() ? { Authorization: `Bearer ${settings.apiKey.trim()}` } : {}) };
  const send = (requestBody: Record<string, unknown>) => {
    settings.onRequest?.(safeRequestPreview(requestBody));
    const outboundInit = copyNetworkRequestMetadata(init, { ...init, headers, body: JSON.stringify(requestBody) });
    return fetchImpl(url, outboundInit);
  };
  let requestBody: Record<string, unknown> = body;
  let response = await send(requestBody);
  if (!response.ok && [400, 422].includes(response.status) && 'reasoning_effort' in requestBody && await providerRejectsParameter(response, 'reasoning_effort')) {
    const { reasoning_effort: _reasoningEffort, ...withoutReasoningEffort } = requestBody;
    requestBody = { ...withoutReasoningEffort, chat_template_kwargs: { enable_thinking: reasoningEffort !== 'none' } };
    response = await send(requestBody);
  }
  if (!response.ok && [400, 422].includes(response.status) && 'chat_template_kwargs' in requestBody && await providerRejectsParameter(response, 'chat_template_kwargs')) {
    const { chat_template_kwargs: _chatTemplateKwargs, ...withoutChatTemplateKwargs } = requestBody;
    requestBody = withoutChatTemplateKwargs;
    response = await send(requestBody);
  }
  // Newer OpenAI models use max_completion_tokens. Some older compatible
  // endpoints still expose only max_tokens, so retry that parameter on 4xx.
  if (!response.ok && [400, 422].includes(response.status) && 'max_completion_tokens' in requestBody && await providerRejectsParameter(response, 'max_completion_tokens')) {
    const { max_completion_tokens, ...legacyBody } = requestBody;
    requestBody = { ...legacyBody, max_tokens: max_completion_tokens };
    response = await send(requestBody);
  }
  if (!response.ok && [400, 422].includes(response.status) && 'stream_options' in requestBody && await providerRejectsParameter(response, 'stream_options')) {
    const { stream_options: _streamOptions, ...withoutStreamOptions } = requestBody;
    requestBody = withoutStreamOptions;
    response = await send(requestBody);
  }
  if (!response.ok && [400, 422].includes(response.status)) {
    const messages = requestBody.messages;
    const hasImageDetail = Array.isArray(messages) && messages.some((message) =>
      message && typeof message === 'object'
      && Array.isArray((message as { content?: unknown }).content)
      && ((message as { content: Array<{ type?: string; image_url?: { detail?: string } }> }).content)
        .some((part) => part.type === 'image_url' && part.image_url?.detail !== undefined),
    );
    if (hasImageDetail && await providerRejectsParameter(response, 'detail')) {
      const fallbackBody = JSON.parse(JSON.stringify(requestBody)) as Record<string, unknown>;
      for (const message of fallbackBody.messages as Array<{ content?: Array<{ type?: string; image_url?: { detail?: string } }> }>) {
        for (const part of message.content ?? []) {
          if (part.type === 'image_url' && part.image_url) delete part.image_url.detail;
        }
      }
      requestBody = fallbackBody;
      response = await send(requestBody);
    }
  }
  if (!response.ok && [400, 422].includes(response.status) && 'response_format' in requestBody && (requestBody.response_format as { type?: string })?.type === 'json_schema' && (await providerRejectsParameter(response, 'response_format') || await providerRejectsParameter(response, 'json_schema'))) {
    requestBody = { ...requestBody, response_format: { type: 'json_object' } };
    response = await send(requestBody);
  }
  if (!response.ok) return response;
  if (source.stream) return response;
  const payload = await response.json() as {
    choices?: Array<{ message?: { content?: string; reasoning_content?: string; reasoning?: string }; finish_reason?: string | null }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
    error?: { message?: string };
  };
  if (payload.error) return new Response(JSON.stringify({ error: payload.error.message }), { status: 200 });
  const completion = payload.choices?.[0]?.message;
  return new Response(JSON.stringify({ message: {
    content: completion?.content ?? '',
    ...((completion?.reasoning_content || completion?.reasoning) ? { thinking: '[raisonnement interne]' } : {}),
  }, done_reason: payload.choices?.[0]?.finish_reason ?? undefined, usage: payload.usage }), {
    status: 200, headers: { 'Content-Type': 'application/json' },
  });
}
