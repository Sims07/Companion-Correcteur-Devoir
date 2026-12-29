import { describe, expect, it } from 'vitest';
import { localWhisperModels, formatWhisperDuration, MAX_DICTATION_SECONDS, REFERENCE_DICTATION } from '../src/evaluation/domain/localWhisperProbe.ts';
describe('POC local Whisper', () => {
  it('pins multilingual models and bounds the recording', () => {
    expect(Object.values(localWhisperModels).every(model => /^[a-f0-9]{40}$/.test(model.revision) && !model.id.endsWith('.en'))).toBe(true);
    expect(MAX_DICTATION_SECONDS).toBe(30);
  });
  it('uses a synthetic reference with decimals and zero; formats milliseconds in French', () => {
    expect(REFERENCE_DICTATION).toContain('un quart');
    expect(REFERENCE_DICTATION).toContain('zéro');
    expect(formatWhisperDuration(1850)).toBe('1,9 s');
  });
});
