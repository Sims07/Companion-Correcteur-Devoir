import type { VoiceDictationPreferences, VoiceDictationSettings } from '../../ports/voiceNotebook.ts';

type LocalStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
// Keys are project-scoped on a shared GitHub Pages origin, but intentionally
// outside the Compagnon backup namespace (these settings belong to this device).
const PREFERENCES = 'sims07/companion-correcteur-devoir/voice-preferences/v1';
const RELAY_SECRET = 'sims07/companion-correcteur-devoir/voice-relay-secret/v1';

function object(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    return value !== null && typeof value === 'object' && !Array.isArray(value)
      ? value as Record<string, unknown> : null;
  } catch { return null; }
}

function endpoint(value: unknown): string {
  if (typeof value !== 'string' || value.length > 2000) return '';
  try {
    const url = new URL(value.trim());
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if ((url.protocol === 'https:' || loopback && url.protocol === 'http:') &&
      !url.username && !url.password && !url.search && !url.hash) return url.href;
  } catch { /* A partially entered or malformed address is not saved. */ }
  return '';
}

function bounded(value: unknown, limit: number): string {
  return typeof value === 'string' && value.length <= limit ? value.trim() : '';
}

export function createVoiceDictationPreferences(storage: LocalStorage): VoiceDictationPreferences {
  return {
    load() {
      try {
        const saved = object(storage.getItem(PREFERENCES));
        if (!saved) return null;
        const relay = endpoint(saved.relay);
        const lmEndpoint = endpoint(saved.lmEndpoint);
        const secret = object(storage.getItem(RELAY_SECRET));
        const relayToken = relay && relay === secret?.endpoint ? bounded(secret?.token, 4096) : '';
        return {
          relay,
          relayToken,
          relayTokenRemembered: Boolean(relayToken),
          connection: { endpoint: lmEndpoint, model: lmEndpoint ? bounded(saved.model, 300) : '', token: '' },
        };
      } catch { return null; }
    },
    save(settings: VoiceDictationSettings) {
      try {
        const lmEndpoint = endpoint(settings.connection.endpoint);
        storage.setItem(PREFERENCES, JSON.stringify({
          relay: endpoint(settings.relay),
          lmEndpoint,
          model: lmEndpoint ? bounded(settings.connection.model, 300) : '',
        }));
        return true;
      } catch { return false; }
    },
    rememberRelayToken(address, value) {
      const relay = endpoint(address);
      const token = bounded(value, 4096);
      if (!relay || !token) return false;
      try {
        if (endpoint(object(storage.getItem(PREFERENCES))?.relay) !== relay) return false;
        storage.setItem(RELAY_SECRET, JSON.stringify({ endpoint: relay, token }));
        return true;
      } catch { return false; }
    },
    forgetRelayToken() {
      try { storage.removeItem(RELAY_SECRET); return true; }
      catch { return false; }
    },
  };
}
