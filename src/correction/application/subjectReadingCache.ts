
import { type BackgroundCorrectionJob } from '../domain/backgroundCorrection.ts';
import type { BackgroundCorrectionRepository } from '../ports/backgroundCorrectionRepository.ts';
import type { GradingModelSettings } from '../ports/aiProvider.ts';

export function createSubjectReadingCache(repository: Pick<BackgroundCorrectionRepository, 'fingerprintImages'>) {
  // Only teacher-provided reference subjects are reusable, never student copies.
  // Keep the cache in this worker session: do not reuse text across restarts or
  // changed model endpoints/models without a fresh reading.
  const subjectTranscriptionCache = new Map<string, string>();

  async function getSubjectCacheKey(job: BackgroundCorrectionJob, settings: GradingModelSettings): Promise<string | null> {
    if (job.correctionMode !== 'separate' || job.subjectImages.length === 0) return null;
    const fingerprint = await repository.fingerprintImages(job.subjectImages);
    return JSON.stringify([
      job.assignmentId,
      settings.endpoint.trim().replace(/[/]+$/, ''),
      settings.apiCompatible === true,
      settings.visionModel?.trim() || job.visionModel,
      settings.transcriptionTokenLimit ?? 2048,
      settings.transcriptionPromptMode ?? 'auto',
      settings.transcriptionRepeatPenalty ?? 1.05,
      settings.transcriptionPenaltyParameter ?? 'none',
      settings.transcriptionFrequencyPenalty ?? null,
      fingerprint,
    ]);
  }

  function rememberSubject(cacheKey: string | null, text: string): void {
    // Never spread a potentially truncated or unverified transcription across copies.
    if (cacheKey && text.trim() && !text.includes('[LECTURE DOUTEUSE')) {
      subjectTranscriptionCache.set(cacheKey, text);
    }
  }
  return { getSubjectCacheKey, rememberSubject, readSubject: (key: string) => subjectTranscriptionCache.get(key) };
}
