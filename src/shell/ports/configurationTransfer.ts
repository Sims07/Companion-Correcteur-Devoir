import type { OperationalConfiguration, TeacherConnection, TeacherModel } from '../../correction/domain/operationalConfiguration.ts';
import type { AiModelConfiguration, AiModelProfile } from '../../shared/domain/aiModelProfiles.ts';

export const SCAN_RELAY_ORIGIN_KEY = 'sims07/companion-correcteur-devoir/scan-relay-origin/v1';
export const CONFIGURATION_FORMAT = 'compagnon-configuration';
export const MAX_CONFIGURATION_BYTES = 2 * 1024 * 1024;
export type PortableConnection = Omit<TeacherConnection, 'token'> & { token?: string };
export type PortableModel = Omit<TeacherModel, 'connection'> & { connection?: PortableConnection };
type PortableExpert = Omit<AiModelConfiguration, 'apiKey'> & { apiKey?: string };
export interface TechnicalConfiguration {
  format: typeof CONFIGURATION_FORMAT;
  version: 1;
  createdAt: string;
  correction?: {
    primary: PortableConnection & { model: string };
    diagram?: PortableModel;
    decision?: PortableModel;
    transcription?: string;
    personalMethods?: OperationalConfiguration['personalMethods'];
  };
  expert?: PortableExpert;
  profiles?: Array<Omit<AiModelProfile, 'configuration'> & { configuration: PortableExpert }>;
  scan?: { origin: string };
  voice?: { relay: string; lmEndpoint: string; model: string; relayToken?: string };
}

export interface ConfigurationTransfer {
  exportConfiguration(includeSecrets: boolean): TechnicalConfiguration;
  parseConfiguration(text: string): TechnicalConfiguration;
  importConfiguration(configuration: TechnicalConfiguration): void;
}
