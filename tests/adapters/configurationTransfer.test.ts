import { describe, expect, it } from 'vitest';
import { createConfigurationTransfer } from '../../src/shell/adapters/storage/configurationTransfer.ts';
import { OPERATIONAL_CONFIGURATION_KEY, operationalConfigurationStorage } from '../../src/correction/adapters/storage/operationalConfiguration.ts';
import { LEGACY_AI_CONFIGURATION_KEY } from '../../src/correction/ports/operationalConfigurationStorage.ts';
import { createVoiceDictationPreferences, VOICE_PREFERENCES_KEY, VOICE_RELAY_SECRET_KEY } from '../../src/correction/adapters/storage/voiceDictationPreferences.ts';
import { SCAN_RELAY_ORIGIN_KEY } from '../../src/shell/ports/configurationTransfer.ts';
import { defaultAiModelConfiguration } from '../../src/shared/domain/aiModelProfiles.ts';

const profilesKey = 'companion-correcteur:ollama-profiles:v1';
const notebookKey = 'companion-correcteur:assignments:v1';
const seed = {
  provider: 'lmstudio' as const, address: 'https://mini.example.invalid:8443/v1/responses', token: 'test-primary-token', model: 'qwen-test',
};
function fixture() {
  const values = new Map<string, string>();
  const storage = { getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); }, removeItem: (key: string) => { values.delete(key); } };
  return { values, storage, transfer: createConfigurationTransfer(storage), correction: operationalConfigurationStorage(storage), voice: createVoiceDictationPreferences(storage) };
}
function source() {
  const data = fixture();
  data.correction.save({ primary: seed, transcription: 'ocr-test', adopted: [], decision: { model: 'decision-test' }, personalMethods: { standard: { enabled: true, strategy: 'generative', concurrency: 4, scheduling: 'continuous', granularity: 'criterion', parameters: { thinking: true, reasoningEffort: 'low' } } } });
  const expert = { ...defaultAiModelConfiguration, endpoint: seed.address, apiKey: 'test-expert-token', analysisModel: 'test-expert-model' };
  data.storage.setItem(LEGACY_AI_CONFIGURATION_KEY, JSON.stringify(expert));
  data.storage.setItem(profilesKey, JSON.stringify([{ id: 'profile-a', name: 'Test', mode: 'single', updatedAt: '2026-12-29', configuration: expert }]));
  const relay = 'https://mini.example.invalid:8443/whisper/v1/audio/transcriptions';
  data.voice.save({ relay, relayToken: 'test-whisper-token', connection: { endpoint: seed.address, model: 'qwen-voice', token: '' } });
  data.voice.rememberRelayToken(relay, 'test-whisper-token');
  data.storage.setItem(SCAN_RELAY_ORIGIN_KEY, 'https://mini.example.invalid:9443');
  data.storage.setItem(notebookKey, '[{"id":"student-only"}]');
  data.storage.setItem('other-site', 'private');
  return data;
}

describe('portable technical configuration', () => {
  it('round-trips model settings, Whisper and scan URLs without copies or secrets by default', () => {
    const from = source(), to = fixture();
    const text = JSON.stringify(from.transfer.exportConfiguration(false));
    expect(text).not.toMatch(/test-(primary|expert|whisper)-token|student-only|other-site|indexedDb/);
    to.storage.setItem(notebookKey, 'destination-notebook');
    to.transfer.importConfiguration(to.transfer.parseConfiguration(text));
    expect(to.correction.read().primary).toEqual({ ...seed, token: '' });
    expect(to.correction.read().personalMethods?.standard?.parameters).toEqual({ thinking: true, reasoningEffort: 'low' });
    expect(to.voice.load()).toMatchObject({ relay: 'https://mini.example.invalid:8443/whisper/v1/audio/transcriptions', relayToken: '', connection: { endpoint: seed.address, model: 'qwen-voice' } });
    expect(to.storage.getItem(SCAN_RELAY_ORIGIN_KEY)).toEqual('https://mini.example.invalid:9443');
    expect(to.storage.getItem(notebookKey)).toEqual('destination-notebook');
    expect(JSON.parse(to.storage.getItem(profilesKey) ?? '[]')[0].configuration.apiKey).toBe('');
  });
  it('includes remembered tokens only on explicit opt-in and restores them bound to their URLs', () => {
    const from = source(), to = fixture();
    const file = from.transfer.exportConfiguration(true);
    expect(file.correction?.primary.token).toBe(seed.token);
    expect(file.voice?.relayToken).toBe('test-whisper-token');
    to.transfer.importConfiguration(to.transfer.parseConfiguration(JSON.stringify(file)));
    expect(to.correction.read().primary.token).toBe(seed.token);
    expect(to.voice.load()?.relayToken).toBe('test-whisper-token');
    expect(JSON.parse(to.storage.getItem(LEGACY_AI_CONFIGURATION_KEY) ?? '{}').apiKey).toBe('test-expert-token');
  });
  it('does not send an existing token to a different address when the file excludes tokens', () => {
    const from = source(), to = source();
    to.correction.save({ primary: { ...seed, address: 'https://different.example.invalid:1234', token: 'unrelated-secret' }, adopted: [] });
    to.transfer.importConfiguration(from.transfer.exportConfiguration(false));
    expect(to.correction.read().primary.token).toBe('');
    expect(to.voice.load()?.relayToken).toBe('test-whisper-token');
  });
  it('preserves same-address secrets and destination-only lab profiles', () => {
    const from = source(), to = source();
    const a = JSON.parse(to.storage.getItem(profilesKey) ?? '[]')[0];
    to.storage.setItem(profilesKey, JSON.stringify([a, { ...a, id: 'profile-b', name: 'Destination' }]));
    to.transfer.importConfiguration(from.transfer.exportConfiguration(false));
    expect(to.correction.read().primary.token).toBe(seed.token);
    expect(JSON.parse(to.storage.getItem(profilesKey) ?? '[]')).toHaveLength(2);
    expect(JSON.parse(to.storage.getItem(profilesKey) ?? '[]')[0].configuration.apiKey).toBe('test-expert-token');
  });
  it('rejects invalid URLs and unrelated backups without touching storage', () => {
    const data = source(), before = [...data.values];
    const file = data.transfer.exportConfiguration(false);
    expect(() => data.transfer.parseConfiguration('{"format":"companion-correcteur-local-backup"}')).toThrow();
    expect(() => data.transfer.importConfiguration({ ...file, correction: { ...file.correction!, primary: { ...file.correction!.primary, address: 'https://foo:password@other.example.invalid' } } })).toThrow();
    expect([...data.values]).toEqual(before);
  });
  it('rolls back earlier writes if the later voice preference write fails', () => {
    const from = source(), to = fixture();
    to.storage.setItem(notebookKey, 'untouched');
    const before = [...to.values];
    const storage = { ...to.storage, setItem(key: string, value: string) { if (key === VOICE_PREFERENCES_KEY) throw new Error('test quota'); to.storage.setItem(key, value); } };
    expect(() => createConfigurationTransfer(storage).importConfiguration(from.transfer.exportConfiguration(true))).toThrow('Impossible d’enregistrer');
    expect([...to.values]).toEqual(before);
    expect(to.storage.getItem(OPERATIONAL_CONFIGURATION_KEY)).toBeNull();
    expect(to.storage.getItem(VOICE_RELAY_SECRET_KEY)).toBeNull();
  });
});
