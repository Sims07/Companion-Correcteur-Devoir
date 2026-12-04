import type { OperationalExecutionProfileStore } from '../ports/operationalExecutionProfile.ts';
import { correctionWorkloads, migrateMethodAssignments, resolveSingleOperationalExecution, standardRevision,
  type CorrectionWorkload, type OperationalConfiguration, type OperationalCatalogues, type ProfileRevision } from '../domain/operationalConfiguration.ts';

export function checkExecutionProfile(
  configuration: OperationalConfiguration, candidate: ProfileRevision, catalogues: OperationalCatalogues,
  category = candidate.profile.validatedWorkload,
) {
  if (!candidate.revision.trim() || candidate.revision === standardRevision || candidate.profile?.version !== 1
    || !Array.isArray(candidate.profile.required) || !candidate.profile.roles
    || (candidate.profile.validatedWorkload && !correctionWorkloads.includes(candidate.profile.validatedWorkload))
    || (candidate.profile.validatedWorkload && candidate.profile.validatedWorkload !== category)) {
    throw new Error('Ce profil de correction ou sa catégorie est invalide.');
  }
  const other = [...configuration.adopted, ...Object.values(configuration.assignments ?? {}).flat()]
    .find(item => item.revision === candidate.revision);
  if (other && JSON.stringify(other.profile) !== JSON.stringify(candidate.profile)) {
    throw new Error('Cette version est déjà connue avec un contenu différent.');
  }
  const run = resolveSingleOperationalExecution({ ...configuration, adopted: [] }, catalogues, category, candidate);
  if (run.revision !== candidate.revision) throw new Error('Un modèle nécessaire à cette méthode est désactivé.');
  return run;
}

function disablePersonal(configuration: OperationalConfiguration, category: CorrectionWorkload): OperationalConfiguration {
  const personal = category !== 'mixed' ? configuration.personalMethods?.[category] : undefined;
  return personal?.enabled ? { ...configuration,
    personalMethods: { ...configuration.personalMethods, [category]: { ...personal, enabled: false } },
  } : configuration;
}

export function adoptExecutionProfile(
  configuration: OperationalConfiguration, candidate: ProfileRevision, catalogues: OperationalCatalogues,
  category = candidate.profile.validatedWorkload,
): OperationalConfiguration {
  checkExecutionProfile(configuration, candidate, catalogues, category);
  if (!category) {
    return configuration.adopted.at(-1)?.revision === candidate.revision ? configuration
      : { ...configuration, adopted: [...configuration.adopted, structuredClone(candidate)] };
  }
  const current = disablePersonal(migrateMethodAssignments(configuration), category);
  const history = current.assignments?.[category] ?? [];
  const next = history.at(-1)?.revision === candidate.revision ? history : [...history, structuredClone(candidate)];
  return { ...current, standardOverrides: { ...current.standardOverrides, [category]: false },
    assignments: { ...current.assignments, [category]: next } };
}

export function selectStandardMethod(configuration: OperationalConfiguration, category: CorrectionWorkload) {
  const current = disablePersonal(migrateMethodAssignments(configuration), category);
  return { ...current, standardOverrides: { ...current.standardOverrides, [category]: true } };
}

export function previousMethod(configuration: OperationalConfiguration, category: CorrectionWorkload, catalogues: OperationalCatalogues,
  available: ReadonlyMap<string, boolean>,
) {
  const current = disablePersonal(migrateMethodAssignments(configuration), category);
  const history = current.assignments?.[category] ?? [];
  for (let index = history.length - (current.standardOverrides?.[category] ? 1 : 2); index >= 0; index--) {
    const item = history[index]!;
    if (available.get(item.revision) !== true) continue;
    try {
      checkExecutionProfile(current, item, catalogues, category);
      return { ...current, standardOverrides: { ...current.standardOverrides, [category]: false },
        assignments: { ...current.assignments, [category]: history.slice(0, index + 1) } };
    } catch { /* Try the most recent usable predecessor. */ }
  }
  return selectStandardMethod(current, category);
}

/** Compatibility with callers adopting an unscoped, legacy publication. */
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
