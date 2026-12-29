import { createVoiceDictationPreferences, VOICE_PREFERENCES_KEY, VOICE_RELAY_SECRET_KEY } from '../../../correction/adapters/storage/voiceDictationPreferences.ts';
import { operationalConfigurationStorage, OPERATIONAL_CONFIGURATION_KEY } from '../../../correction/adapters/storage/operationalConfiguration.ts';
import { LEGACY_AI_CONFIGURATION_KEY } from '../../../correction/ports/operationalConfigurationStorage.ts';
import { personalWorkloads, readPersonalMethod } from '../../../correction/domain/personalCorrectionMethod.ts';
import type { TeacherConnection, TeacherModel } from '../../../correction/domain/operationalConfiguration.ts';
import { parseAiModelConfiguration, parseAiModelProfiles, type AiModelConfiguration, type AiModelProfile } from '../../../shared/domain/aiModelProfiles.ts';
import { scanOrigin } from '../../../evaluation/ports/scanRelay.ts';
import { CONFIGURATION_FORMAT, SCAN_RELAY_ORIGIN_KEY, MAX_CONFIGURATION_BYTES, type ConfigurationTransfer, type PortableConnection, type PortableModel, type TechnicalConfiguration } from '../../ports/configurationTransfer.ts';

const PROFILES_KEY = 'companion-correcteur:ollama-profiles:v1';
type StorageAccess = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const keys = [OPERATIONAL_CONFIGURATION_KEY, LEGACY_AI_CONFIGURATION_KEY, PROFILES_KEY, VOICE_PREFERENCES_KEY, VOICE_RELAY_SECRET_KEY, SCAN_RELAY_ORIGIN_KEY];
const invalid = () => new Error('Le fichier de configuration Compagnon est invalide ou incompatible.');
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid();
  return value as Record<string, unknown>;
}
function string(value: unknown, limit = 4096): string {
  if (typeof value !== 'string' || value.length > limit) throw invalid();
  return value;
}
function address(value: unknown, voice = false): string {
  const text = string(value, 2000).trim();
  if (!text) return '';
  let url: URL;
  try { url = new URL(text); } catch { throw invalid(); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw invalid();
  if (voice && url.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw invalid();
  return voice ? url.href : text;
}
function connection(value: unknown): PortableConnection {
  const v = object(value);
  if (v.provider !== 'lmstudio' && v.provider !== 'compatible') throw invalid();
  return { provider: v.provider, address: address(v.address), ...(v.token !== undefined && { token: string(v.token) }) };
}
function model(value: unknown): PortableModel {
  const v = object(value);
  for (const prop of ['enabled', 'useSeparateConnection']) if (v[prop] !== undefined && typeof v[prop] !== 'boolean') throw invalid();
  return { model: string(v.model, 512), ...(v.enabled !== undefined && { enabled: v.enabled as boolean }),
    ...(v.useSeparateConnection !== undefined && { useSeparateConnection: v.useSeparateConnection as boolean }),
    ...(v.connection !== undefined && { connection: connection(v.connection) }) };
}
function expert(value: unknown): NonNullable<TechnicalConfiguration['expert']> {
  const v = object(value);
  if (v.apiCompatible !== true || typeof v.analysisModel !== 'string' || typeof v.visionModel !== 'string') throw invalid();
  const endpoint = address(v.endpoint);
  if (!endpoint) throw invalid();
  // Use the canonical parser rather than trusting arbitrary fields in an imported JSON object.
  const { apiKey: _key, ...parsed } = parseAiModelConfiguration(JSON.stringify(v));
  return { ...parsed, endpoint, ...(v.apiKey !== undefined && { apiKey: string(v.apiKey) }) };
}
function profile(value: unknown): NonNullable<TechnicalConfiguration['profiles']>[number] {
  const v = object(value);
  if (v.mode !== 'single' && v.mode !== 'compare' && v.mode !== 'arbitrate') throw invalid();
  const id = string(v.id, 512), name = string(v.name, 512), updatedAt = string(v.updatedAt, 64);
  if (!id.trim() || !name.trim()) throw invalid();
  return { id, name, mode: v.mode, updatedAt, configuration: expert(v.configuration) };
}
function validate(value: unknown): TechnicalConfiguration {
  const v = object(value);
  if (v.format !== CONFIGURATION_FORMAT || v.version !== 1 || !Number.isFinite(Date.parse(string(v.createdAt, 64)))) throw invalid();
  const result: TechnicalConfiguration = { format: CONFIGURATION_FORMAT, version: 1, createdAt: v.createdAt as string };
  if (v.correction !== undefined) {
    const c = object(v.correction), p = object(c.primary);
    const methods = c.personalMethods === undefined ? undefined : object(c.personalMethods);
    result.correction = { primary: { ...connection(p), model: string(p.model, 512) },
      ...(c.diagram !== undefined && { diagram: model(c.diagram) }), ...(c.decision !== undefined && { decision: model(c.decision) }),
      ...(c.transcription !== undefined && { transcription: string(c.transcription, 512) }),
      ...(methods && { personalMethods: Object.fromEntries(personalWorkloads.flatMap(workload => {
        const parsed = readPersonalMethod(methods[workload], workload); return parsed ? [[workload, parsed]] : [];
      })) }) };
  }
  if (v.expert !== undefined) result.expert = expert(v.expert);
  if (v.profiles !== undefined) {
    if (!Array.isArray(v.profiles) || v.profiles.length > 200) throw invalid();
    result.profiles = v.profiles.map(profile);
    if (new Set(result.profiles.map(p => p.id)).size !== result.profiles.length) throw invalid();
  }
  if (v.scan !== undefined) result.scan = { origin: scanOrigin(string(object(v.scan).origin, 2000)) };
  if (v.voice !== undefined) {
    const voice = object(v.voice);
    result.voice = { relay: address(voice.relay, true), lmEndpoint: address(voice.lmEndpoint, true), model: string(voice.model, 512),
      ...(voice.relayToken !== undefined && { relayToken: string(voice.relayToken) }) };
    if (result.voice.relayToken && !result.voice.relay) throw invalid();
  }
  if (!result.correction && !result.expert && !result.profiles?.length && !result.voice && !result.scan) throw invalid();
  return result;
}
function optionalConnection(c: TeacherConnection, include: boolean): PortableConnection {
  return { address: c.address, provider: c.provider, ...(include && { token: c.token }) };
}
function optionalModel(m: TeacherModel, include: boolean): PortableModel {
  const { connection: c, ...rest } = m;
  return { ...rest, ...(c && { connection: optionalConnection(c, include) }) };
}
function optionalExpert(config: AiModelConfiguration, include: boolean) {
  const { apiKey, ...rest } = config;
  return { ...rest, ...(include && { apiKey }) };
}
function restoreConnection(incoming: PortableConnection, current?: TeacherConnection): TeacherConnection {
  return { ...incoming, token: incoming.token ?? (current?.address === incoming.address && current.provider === incoming.provider ? current.token : '') };
}
function restoreModel(incoming?: PortableModel, current?: TeacherModel): TeacherModel | undefined {
  if (!incoming) return undefined;
  const { connection: c, ...rest } = incoming;
  return { ...rest, ...(c && { connection: restoreConnection(c, current?.connection) }) };
}
function restoreExpert(incoming: NonNullable<TechnicalConfiguration['expert']>, current?: AiModelConfiguration): AiModelConfiguration {
  return { ...incoming, apiKey: incoming.apiKey ?? (current?.endpoint === incoming.endpoint ? current.apiKey : '') };
}

export function createConfigurationTransfer(storage: StorageAccess): ConfigurationTransfer {
  const correction = operationalConfigurationStorage(storage);
  const voice = createVoiceDictationPreferences(storage);
  return {
    exportConfiguration(includeSecrets) {
      const c = correction.read(), voiceSettings = voice.load(), rawExpert = storage.getItem(LEGACY_AI_CONFIGURATION_KEY);
      const profiles = parseAiModelProfiles(storage.getItem(PROFILES_KEY));
      const origin = storage.getItem(SCAN_RELAY_ORIGIN_KEY);
      const configuration = validate({ format: CONFIGURATION_FORMAT, version: 1, createdAt: new Date().toISOString(),
        correction: { primary: { ...optionalConnection(c.primary, includeSecrets), model: c.primary.model },
          ...(c.diagram && { diagram: optionalModel(c.diagram, includeSecrets) }),
          ...(c.decision && { decision: optionalModel(c.decision, includeSecrets) }),
          ...(c.transcription !== undefined && { transcription: c.transcription }),
          ...(c.personalMethods && { personalMethods: c.personalMethods }) },
        ...(rawExpert && { expert: optionalExpert(parseAiModelConfiguration(rawExpert), includeSecrets) }),
        ...(profiles.length && { profiles: profiles.map(p => ({ ...p, configuration: optionalExpert(p.configuration, includeSecrets) })) }),
        ...(origin && { scan: { origin } }),
        ...(voiceSettings && { voice: { relay: voiceSettings.relay, lmEndpoint: voiceSettings.connection.endpoint, model: voiceSettings.connection.model,
          ...(includeSecrets && voiceSettings.relayTokenRemembered && { relayToken: voiceSettings.relayToken }) } }) });
      if (new Blob([JSON.stringify(configuration, null, 2)]).size > MAX_CONFIGURATION_BYTES) throw invalid();
      return configuration;
    },
    parseConfiguration(text) {
      if (new Blob([text]).size > MAX_CONFIGURATION_BYTES) throw invalid();
      try { return validate(JSON.parse(text)); } catch { throw invalid(); }
    },
    importConfiguration(input) {
      const config = validate(input);
      const before = new Map(keys.map(key => [key, storage.getItem(key)]));
      try {
        if (config.correction) {
          const previous = correction.read(), c = config.correction;
          correction.save({ ...previous, primary: { ...restoreConnection(c.primary, previous.primary), model: c.primary.model },
            diagram: restoreModel(c.diagram, previous.diagram), decision: restoreModel(c.decision, previous.decision),
            transcription: c.transcription, personalMethods: c.personalMethods });
        }
        if (config.expert) storage.setItem(LEGACY_AI_CONFIGURATION_KEY, JSON.stringify(restoreExpert(config.expert, parseAiModelConfiguration(before.get(LEGACY_AI_CONFIGURATION_KEY) ?? null))));
        if (config.profiles) {
          const existing = new Map<string, AiModelProfile>(parseAiModelProfiles(before.get(PROFILES_KEY) ?? null).map(p => [p.id, p]));
          for (const p of config.profiles) existing.set(p.id, { ...p, configuration: restoreExpert(p.configuration, existing.get(p.id)?.configuration) });
          storage.setItem(PROFILES_KEY, JSON.stringify([...existing.values()]));
        }
        if (config.scan) storage.setItem(SCAN_RELAY_ORIGIN_KEY, config.scan.origin);
        if (config.voice) {
          const previous = voice.load(), v = config.voice;
          if (!voice.save({ relay: v.relay, relayToken: '', connection: { endpoint: v.lmEndpoint, model: v.model, token: '' } })) throw invalid();
          const token = v.relayToken ?? (previous?.relay === v.relay ? previous.relayToken : '');
          if (token ? !voice.rememberRelayToken(v.relay, token) : !voice.forgetRelayToken()) throw invalid();
        }
      } catch {
        for (const [key, raw] of before) {
          try { if (raw === null) storage.removeItem(key); else storage.setItem(key, raw); } catch { /* Best effort rollback; never touch notebooks. */ }
        }
        throw new Error('Impossible d’enregistrer la configuration. Les réglages précédents ont été conservés dans la mesure du possible.');
      }
    },
  };
}
