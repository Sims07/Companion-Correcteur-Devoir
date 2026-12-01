import type { OperationalExecutionProfileStore } from '../ports/operationalExecutionProfile.ts';
import { resolveOperationalExecution, standardRevision, type OperationalConfiguration, type OperationalCatalogues, type ProfileRevision } from '../domain/operationalConfiguration.ts';

export function adoptExecutionProfile(
  configuration: OperationalConfiguration, candidate: ProfileRevision, catalogues: OperationalCatalogues,
): OperationalConfiguration {
  if (!candidate.revision.trim() || candidate.revision === standardRevision || candidate.profile?.version !== 1
    || !Array.isArray(candidate.profile.required) || !candidate.profile.roles) {
    throw new Error('Ce profil de correction ou sa version est invalide.');
  }
  const previous = configuration.adopted.find(item => item.revision === candidate.revision);
  if (previous && JSON.stringify(previous.profile) !== JSON.stringify(candidate.profile)) {
    throw new Error('Cette version est déjà connue avec un contenu différent.');
  }
  const next = configuration.adopted.at(-1)?.revision === candidate.revision ? configuration
    : { ...configuration, adopted: [...configuration.adopted, structuredClone(candidate)] };
  resolveOperationalExecution(next, catalogues, candidate.profile.validatedWorkload);
  return next;
}

/** The shell composes the Laboratory reader with this Correction-owned adoption port. */
export function operationalProfileStore(
  get: () => OperationalConfiguration,
  apply: (configuration: OperationalConfiguration) => void,
  catalogues: () => OperationalCatalogues,
): OperationalExecutionProfileStore {
  return {
    async read() { return structuredClone(get().adopted.at(-1)); },
    async adopt(revision, profile) { apply(adoptExecutionProfile(get(), { revision, profile }, catalogues())); },
  };
}
