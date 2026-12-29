export const localWhisperModels = {
  tiny: { id: 'Xenova/whisper-tiny', revision: '5332fcc35e32a33b86612b9a57a89be7906102b1' },
  base: { id: 'Xenova/whisper-base', revision: '64da57285918e20ea79ea5c88eed7197933abaa8' },
} as const;
export type WhisperModel = keyof typeof localWhisperModels;
export type WhisperBackend = 'webgpu' | 'wasm';
export type WhisperRequest = { kind: 'prepare'; model: WhisperModel; backend: WhisperBackend; offline: boolean } | { kind: 'transcribe'; audio: Float32Array };
export type WhisperResponse = { kind: 'progress'; message: string } | { kind: 'prepared'; elapsed: number } | { kind: 'transcript'; text: string; elapsed: number } | { kind: 'error'; message: string };
export const MAX_DICTATION_SECONDS = 30;
export const MAX_AUDIO_BYTES = 8 * 1024 * 1024;
export const REFERENCE_DICTATION = 'Deux points à la première, un et demi à la deuxième, un quart à la trois a, zéro à la trois b.';
export function formatWhisperDuration(ms: number) { return (ms / 1000).toFixed(1).replace('.', ',') + ' s'; }
