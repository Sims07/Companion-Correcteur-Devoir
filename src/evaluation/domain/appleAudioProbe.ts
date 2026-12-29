import { APPLE_NOTES_MAX_RESULT, buildAppleNotesPrompt, validateAppleNotesJson } from './appleNotesProbe.ts';
import { localJsonExamples } from './localJsonProbe.ts';

export const APPLE_AUDIO_SHORTCUT_NAME = 'Compagnon Notes Audio';
export const APPLE_AUDIO_PREFIX = 'COMPAGNON_AUDIO_POC_V1:';
export const APPLE_AUDIO_SESSION_TTL_MS = 10 * 60 * 1000;
const markerPattern = /^COMPAGNON_AUDIO_POC_V1:[a-f0-9]{32}$/;
export const appleAudioFixtures = [
  localJsonExamples[0],
  localJsonExamples[8],
  localJsonExamples[5],
  { label: 'Dictée libre fictive', text: '', expected: undefined },
] as const;
export type AppleAudioSession = { marker: string; fixture: number; startedAt: number };

export function createAppleAudioMarker(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return APPLE_AUDIO_PREFIX + Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

/** The only text in the URL is a random, non-sensitive correlation marker.
 * No recording, prompt, statement, student ID, assignment ID or score. */
export function buildAppleAudioShortcutUrl(marker: string): string {
  if (!markerPattern.test(marker)) throw new Error('Marque de session invalide.');
  return 'shortcuts://run-shortcut?name=' + encodeURIComponent(APPLE_AUDIO_SHORTCUT_NAME) +
    '&input=text&text=' + encodeURIComponent(marker);
}

/** Fixed synthetic rubric for this experimental shortcut only. The real
 * assignment prompt remains the responsibility of Compagnon. */
export const APPLE_AUDIO_PROMPT_TEMPLATE = buildAppleNotesPrompt('TEXTE_TRANSCRIT')
  .split('\n').slice(1).join('\n').replace('TEXTE_TRANSCRIT', '[Texte transcrit]');

export function parseAppleAudioSession(raw: string, now: number): AppleAudioSession | undefined {
  try {
    const value = JSON.parse(raw) as Partial<AppleAudioSession> | null;
    if (!value || typeof value.marker !== 'string' || !markerPattern.test(value.marker) ||
        typeof value.fixture !== 'number' || !Number.isInteger(value.fixture) ||
        value.fixture < 0 || value.fixture >= appleAudioFixtures.length ||
        typeof value.startedAt !== 'number' || !Number.isFinite(value.startedAt) ||
        now < value.startedAt || now - value.startedAt >= APPLE_AUDIO_SESSION_TTL_MS) return undefined;
    return { marker: value.marker, fixture: value.fixture, startedAt: value.startedAt };
  } catch { return undefined; }
}

export function validateAppleAudioResult(raw: string, marker: string): ReturnType<typeof validateAppleNotesJson> {
  if (!markerPattern.test(marker) || raw.length > APPLE_NOTES_MAX_RESULT + 128)
    return { valid: false, error: 'Réponse audio vide, invalide ou trop volumineuse.' };
  const newline = raw.indexOf('\n');
  if (newline < 0 || raw.slice(0, newline).replace(/\r$/, '') !== marker)
    return { valid: false, error: 'Ce résultat ne correspond pas à cette dictée. Vérifiez le raccourci ou attendez sa notification.' };
  return validateAppleNotesJson(raw.slice(newline + 1));
}
