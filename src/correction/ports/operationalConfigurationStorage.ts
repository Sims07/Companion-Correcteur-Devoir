import type { OperationalConfiguration } from '../domain/operationalConfiguration.ts';

export const LEGACY_AI_CONFIGURATION_KEY = 'companion-correcteur:ollama-configuration:v1';
export interface OperationalConfigurationStorage {
  read(): OperationalConfiguration;
  save(configuration: OperationalConfiguration): void;
}
