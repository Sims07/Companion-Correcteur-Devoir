import { personalWorkloads, readPersonalMethod } from '../../domain/personalCorrectionMethod.ts';
import { readInitialConfiguration } from '../../../shared/domain/aiModelProfiles.ts';
import { correctionWorkloads, migrateMethodAssignments, migrateOperationalConfiguration, type OperationalConfiguration, type ProfileRevision, type TeacherConnection, type TeacherModel } from '../../domain/operationalConfiguration.ts';

import { LEGACY_AI_CONFIGURATION_KEY, type OperationalConfigurationStorage } from '../../ports/operationalConfigurationStorage.ts';

export const OPERATIONAL_CONFIGURATION_KEY = 'companion:correction-ai:v1';

type LocalStorage = Pick<Storage, 'getItem' | 'setItem'>;

function isConnection(value: unknown): value is TeacherConnection {
  if (!value || typeof value !== 'object') return false;
  const connection = value as Partial<TeacherConnection>;
  return ['lmstudio', 'compatible'].includes(connection.provider ?? '')
    && typeof connection.address === 'string' && typeof connection.token === 'string';
}

function isModel(value: unknown): value is TeacherModel {
  if (!value || typeof value !== 'object') return false;
  const model = value as Partial<TeacherModel>;
  return typeof model.model === 'string'
    && (model.enabled === undefined || typeof model.enabled === 'boolean')
    && (model.useSeparateConnection === undefined || typeof model.useSeparateConnection === 'boolean')
    && (model.connection === undefined || isConnection(model.connection));
}

export function operationalConfigurationStorage(storage: LocalStorage): OperationalConfigurationStorage {
  return {
    read(): OperationalConfiguration {
      let legacy: string | null = null;
      try {
        legacy = storage.getItem(LEGACY_AI_CONFIGURATION_KEY);
        const value = JSON.parse(storage.getItem(OPERATIONAL_CONFIGURATION_KEY) ?? 'null') as Partial<OperationalConfiguration> | null;
        // A retired primary connection must never inherit an unrelated laboratory token.
        if (value?.primary && !isConnection(value.primary)) return migrateOperationalConfiguration(readInitialConfiguration(null));
        if (value && isModel(value.primary) && isConnection(value.primary)) {
          return migrateMethodAssignments({
            primary: value.primary,
            ...(isModel(value.diagram) ? { diagram: value.diagram } : {}),
            ...(isModel(value.decision) ? { decision: value.decision } : {}),
            ...(typeof value.transcription === 'string' ? { transcription: value.transcription } : {}),
            adopted: Array.isArray(value.adopted) ? value.adopted.filter(isRevision) : [],
            ...(value.assignments && { assignments: Object.fromEntries(correctionWorkloads.flatMap(category => {
              const rows = value.assignments?.[category];
              return Array.isArray(rows) ? [[category, rows.filter(item => isRevision(item) && (!item.profile.validatedWorkload || item.profile.validatedWorkload === category))]] : [];
            })) }),
            ...(value.personalMethods && { personalMethods: Object.fromEntries(personalWorkloads.flatMap(category => {
              const method = readPersonalMethod(value.personalMethods?.[category], category);
              return method ? [[category, method]] : [];
            })) }),
            ...(value.standardOverrides && { standardOverrides: Object.fromEntries(correctionWorkloads.flatMap(category =>
              typeof value.standardOverrides?.[category] === 'boolean' ? [[category, value.standardOverrides[category]]] : [])) }),
          });
        }
      } catch { /* Missing or damaged settings can be rebuilt from the legacy configuration. */ }
      return migrateOperationalConfiguration(readInitialConfiguration(legacy));
    },
    save(configuration: OperationalConfiguration) {
      storage.setItem(OPERATIONAL_CONFIGURATION_KEY, JSON.stringify(configuration));
    },
  };
}

function isRevision(value: unknown): value is ProfileRevision {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<ProfileRevision>;
  return typeof item.revision === 'string' && Boolean(item.revision.trim()) && item.profile?.version === 1;
}

/** Prepare an older backup for the normal restore conflict policy. Keep the
 * historical key for Laboratory settings and give a modern operational entry precedence. */
export function migrateOperationalBackupSettings(settings: Record<string, string>): Record<string, string> {
  const legacy = settings[LEGACY_AI_CONFIGURATION_KEY];
  if (!legacy || Object.hasOwn(settings, OPERATIONAL_CONFIGURATION_KEY)) return settings;
  try {
    const value: unknown = JSON.parse(legacy);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return settings;
    const configuration = migrateOperationalConfiguration(readInitialConfiguration(legacy));
    return { ...settings, [OPERATIONAL_CONFIGURATION_KEY]: JSON.stringify(configuration) };
  } catch {
    return settings;
  }
}
