export const localWhisperModels = {
  tiny: { id: 'Xenova/whisper-tiny', revision: '5332fcc35e32a33b86612b9a57a89be7906102b1', label: 'Whisper Tiny multilingue (léger)', downloadMb: 70, experimental: false },
  base: { id: 'Xenova/whisper-base', revision: '64da57285918e20ea79ea5c88eed7197933abaa8', label: 'Whisper Base multilingue', downloadMb: 110, experimental: false },
  small: { id: 'onnx-community/whisper-small', revision: '36050c46d777d46dc4b5f43f6d90574fc38f8732', label: 'Whisper Small multilingue (expérimental)', downloadMb: 280, experimental: true },
  turbo: { id: 'onnx-community/whisper-large-v3-turbo', revision: '2f3ff544dec10f61ab7bcc7ba538766300ab5f91', label: 'Whisper Large-v3 Turbo (expérimental)', downloadMb: 1120, experimental: true },
} as const;
export type WhisperModel = keyof typeof localWhisperModels;
export type WhisperBackend = 'webgpu' | 'wasm';
export type WhisperRequest = { kind: 'prepare'; model: WhisperModel; backend: WhisperBackend; offline: boolean } | { kind: 'transcribe'; audio: Float32Array };
export type WhisperResponse = { kind: 'progress'; message: string } | { kind: 'prepared'; elapsed: number } | { kind: 'transcript'; text: string; elapsed: number } | { kind: 'error'; message: string };
export const MAX_DICTATION_SECONDS = 30;
export const MAX_AUDIO_BYTES = 8 * 1024 * 1024;
export const REFERENCE_DICTATION = 'Deux points à la première, un et demi à la deuxième, un quart à la trois a, zéro à la trois b.';
export function formatWhisperDuration(ms: number) { return (ms / 1000).toFixed(1).replace('.', ',') + ' s'; }

/** A conservative quality heuristic, not a correction or a proof of hallucination.
 * Repeated grades in distinct questions are legitimate. Only flag long
 * uninterrupted runs of the same word/number or short phrase.
 */
export function hasManifestWhisperLoop(text: string): boolean {
  const tokens = text.toLocaleLowerCase('fr-FR').match(/\p{N}+(?:[.,]\p{N}+)?|[\p{L}\p{M}]+/gu) ?? [];
  for (let period = 1; period <= 6; period++) {
    const repeats = period === 1 ? 12 : 8;
    for (let start = 0; start + period * repeats <= tokens.length; start++) {
      let offset = period;
      for (; offset < period * repeats; offset++) {
        if (tokens[start + offset] !== tokens[start + offset % period]) break;
      }
      if (offset === period * repeats) return true;
    }
  }
  return false;
}

/** The browser's audio container must match the exported extension, including
 * Safari MediaRecorder's audio/mp4 (AAC). Do not relabel an unknown container.
 */
export function whisperAudioFilename(mime: string): string {
  const type = mime.split(';', 1)[0].trim().toLowerCase();
  const extensions: Record<string, string> = {
    'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/m4a': 'm4a',
    'video/mp4': 'mp4', 'audio/webm': 'webm', 'audio/wav': 'wav',
    'audio/wave': 'wav', 'audio/x-wav': 'wav', 'audio/vnd.wave': 'wav',
    'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/aac': 'aac',
  };
  return 'dictee-fictive' + (extensions[type] ? '.' + extensions[type] : '');
}
