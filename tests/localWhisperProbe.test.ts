import { describe, expect, it } from 'vitest';
import { localWhisperModels, formatWhisperDuration, hasManifestWhisperLoop, whisperAudioFilename, MAX_DICTATION_SECONDS, REFERENCE_DICTATION } from '../src/evaluation/domain/localWhisperProbe.ts';
describe('POC local Whisper', () => {
  it('pins multilingual models and bounds the recording', () => {
    expect(Object.values(localWhisperModels).every(model => /^[a-f0-9]{40}$/.test(model.revision) && !model.id.endsWith('.en'))).toBe(true);
    expect(MAX_DICTATION_SECONDS).toBe(30);
    expect(localWhisperModels.small).toMatchObject({ experimental: true, downloadMb: 280 });
    expect(localWhisperModels.turbo).toMatchObject({ experimental: true, downloadMb: 1120 });
    expect(localWhisperModels.tiny.experimental).toBe(false);
  });
  it('detects pathological contiguous repetition without changing raw text', () => {
    expect(hasManifestWhisperLoop('Pour le moment, pour ' + Array(60).fill('3').join(', '))).toBe(true);
    expect(hasManifestWhisperLoop(Array(8).fill('un point').join(', '))).toBe(true);
    expect(hasManifestWhisperLoop('Un point à la première, un point à la deuxième, un point à la troisième.')).toBe(false);
    expect(hasManifestWhisperLoop('3, 3, 3, 3, 3, 3, 3, 3')).toBe(false);
    expect(hasManifestWhisperLoop('1,5 ; 1,75 ; 1,5 ; 1,75 ; 1,5 ; 1,75')).toBe(false);
  });
  it('exports the correct filename for Safari AAC, WAV and WebM', () => {
    expect(whisperAudioFilename('audio/mp4;codecs=mp4a.40.2')).toBe('dictee-fictive.m4a');
    expect(whisperAudioFilename('audio/wav')).toBe('dictee-fictive.wav');
    expect(whisperAudioFilename('audio/webm;codecs=opus')).toBe('dictee-fictive.webm');
    expect(whisperAudioFilename('application/octet-stream')).toBe('dictee-fictive');
  });
  it('uses a synthetic reference with decimals and zero; formats milliseconds in French', () => {
    expect(REFERENCE_DICTATION).toContain('un quart');
    expect(REFERENCE_DICTATION).toContain('zéro');
    expect(formatWhisperDuration(1850)).toBe('1,9 s');
  });
});
