import { describe, expect, it } from 'vitest';
import { createVoiceDictationPreferences } from '../../src/correction/adapters/storage/voiceDictationPreferences.ts';

function fixture() {
  const values = new Map<string, string>();
  const preferences = createVoiceDictationPreferences({
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: key => { values.delete(key); },
  });
  return { preferences, values };
}

const config = {
  relay: 'https://relay.example.invalid/v1/audio/transcriptions',
  relayToken: 'test-secret',
  connection: {
    endpoint: 'https://models.example.invalid/v1/responses',
    model: 'test-model',
    token: 'inherited-test-secret',
  },
};

describe('device-local dictation preferences', () => {
  it('restores addresses and model without persisting any implicit tokens or backup keys', () => {
    const { preferences, values } = fixture();
    expect(preferences.load()).toBeNull();
    expect(preferences.save(config)).toBe(true);
    expect(preferences.load()).toEqual({
      ...config, relayToken: '', relayTokenRemembered: false,
      connection: { ...config.connection, token: '' },
    });
    expect([...values.keys()].some(key => /^companion(?:-|:)/.test(key))).toBe(false);
    expect(JSON.stringify([...values])).not.toContain('test-secret');
  });

  it('preserves long model identifiers supported by the LM Studio catalogue', () => {
    const { preferences } = fixture();
    const model = 'local-model-'.padEnd(512, 'x');
    expect(preferences.save({ ...config, connection: { ...config.connection, model } })).toBe(true);
    expect(preferences.load()?.connection.model).toBe(model);
  });

  it('restores an opted-in token only at the address it was saved for', () => {
    const { preferences, values } = fixture();
    preferences.save(config);
    expect(preferences.rememberRelayToken(config.relay, config.relayToken)).toBe(true);
    expect(preferences.load()?.relayToken).toBe(config.relayToken);
    expect(preferences.load()?.relayTokenRemembered).toBe(true);
    const newRelay = 'https://other.example.invalid/v1/audio/transcriptions';
    expect(preferences.rememberRelayToken(newRelay, config.relayToken)).toBe(false);
    preferences.save({ ...config, relay: newRelay });
    expect(preferences.load()?.relayToken).toBe('');
    expect(preferences.forgetRelayToken()).toBe(true);
    expect(JSON.stringify([...values])).not.toContain('test-secret');
  });

  it('does not save credential-bearing URLs or their model', () => {
    const { preferences, values } = fixture();
    preferences.save({
      ...config, relay: 'https://account:secret@relay.example.invalid/',
      connection: { ...config.connection, endpoint: 'https://models.example.invalid/?token=secret' },
    });
    expect(preferences.load()).toEqual({
      relay: '', relayToken: '', relayTokenRemembered: false,
      connection: { endpoint: '', model: '', token: '' },
    });
    expect(JSON.stringify([...values])).not.toContain('secret');
  });

  it('makes storage failures explicit without blocking the session', () => {
    const denied = () => { throw new Error('test storage refusal'); };
    const storage = createVoiceDictationPreferences({ getItem: denied, setItem: denied, removeItem: denied });
    expect(storage.load()).toBeNull();
    expect(storage.save(config)).toBe(false);
    expect(storage.rememberRelayToken(config.relay, config.relayToken)).toBe(false);
    expect(storage.forgetRelayToken()).toBe(false);
  });
});
