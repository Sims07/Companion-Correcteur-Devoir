import type { ExecutionProfile } from '../domain/executionProfile.ts';

export interface PublishedMethod {
  revision: string;
  profile: ExecutionProfile;
  label?: string;
  promotedAt?: string;
}

export interface OperationalSelection {
  revision: string;
  source?: 'personal';
  profile: ExecutionProfile;
  label?: string;
  promotedAt?: string;
  fallback?: { requestedRevision: string; reason: string };
}

/** Resolve one immutable published method against the locally configured engine.
 * Readiness of the publication and readiness of its models are independent. */
export function selectOperationalMethod<T>(
  candidate: PublishedMethod | undefined, availability: boolean | undefined,
  resolve: (candidate?: PublishedMethod) => T,
): { value: T; selected?: PublishedMethod; fallback?: OperationalSelection['fallback'] } {
  if (!candidate) return { value: resolve() };
  let reason: string;
  if (availability === false) reason = 'Cette méthode a été retirée ou n’est plus disponible.';
  else if (availability === undefined) reason = 'La disponibilité de la méthode n’a pas pu être confirmée.';
  else {
    try { return { value: resolve(candidate), selected: candidate }; }
    catch (error) {
      reason = error instanceof Error ? error.message : 'La méthode est incompatible avec les réglages actuels.';
    }
  }
  return { value: resolve(), fallback: { requestedRevision: candidate.revision, reason } };
}
