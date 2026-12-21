export type AiTransport = 'ollama' | 'openai' | 'lmstudio-chat' | 'lmstudio-responses';

/** Keep the endpoint as the persisted source of truth (legacy profiles need no migration). */
export function aiTransport(apiCompatible: boolean, endpoint: string): AiTransport {
  if (!apiCompatible) return 'ollama';
  if (/\/api\/v1\/chat\/?$/.test(endpoint.trim())) return 'lmstudio-chat';
  if (/\/v1\/responses\/?$/.test(endpoint.trim())) return 'lmstudio-responses';
  return 'openai';
}

export function responsesEndpoint(endpoint: string): string | undefined {
  const value = endpoint.trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[^/?#]+(?:\/[^?#]*)?$/i.test(value)) return undefined;
  if (/\/v1\/responses$/.test(value)) return value;
  if (/\/(?:api\/v1\/chat|v1\/chat\/completions|v1)$/.test(value))
    return value.replace(/\/(?:api\/v1\/chat|v1\/chat\/completions|v1)$/, '/v1/responses');
  return undefined;
}

/** Switching transports never silently sends data to a different configured host. */
export function endpointForTransport(endpoint: string, from: AiTransport, to: AiTransport): string {
  if (from === to) return endpoint;
  if (to === 'ollama') return '';
  const value = from === 'ollama' ? 'http://localhost:1234' : endpoint.trim().replace(/\/+$/, '');
  const base = value.replace(/\/(?:api\/v1\/chat|v1\/chat\/completions|v1\/responses|v1)$/, '');
  return base + (to === 'lmstudio-chat' ? '/api/v1/chat' : to === 'lmstudio-responses' ? '/v1/responses' : '/v1/chat/completions');
}

/** Local-only execution for promoted methods: no public API host or embedded credentials. */
export function isPrivateInferenceEndpoint(endpoint: string): boolean {
  try {
    const url = new URL(endpoint);
    const host = url.hostname.toLowerCase();
    const localName = /^(?:localhost|[a-z][a-z0-9-]*|[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:local|lan|home\.arpa|internal))$/.test(host);
    const localIp = /^(?:127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|\[::1\]|\[(?:f[cd][0-9a-f]{2}|fe[89ab][0-9a-f]):[0-9a-f:]+\])$/.test(host);
    return (localName || localIp) && /^https?:$/.test(url.protocol) && !url.username && !url.password && !url.search && !url.hash;
  } catch { return false; }
}

/** Native decisions require a local LM Studio route. */
export function supportsLocalSystemOne(config: { apiCompatible?: boolean; endpoint?: string }): boolean {
  if (config.apiCompatible === false) return false;
  if (config.apiCompatible === undefined) return true;
  const endpoint = config.endpoint ?? '';
  if (aiTransport(true, endpoint) === 'openai') return false;
  try {
    const url = new URL(endpoint);
    const local = /^(?:localhost|\[::1\]|[a-z0-9-]+(?:\.[a-z0-9-]+)*\.local|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+)$/i.test(url.hostname);
    return local && /^https?:$/.test(url.protocol) && !url.username && !url.password && !url.search && !url.hash;
  } catch { return false; }
}
