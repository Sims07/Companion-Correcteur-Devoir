import { EXPERT_CONFIGURATION_KEY } from '../../../evaluation/ports/expertConfiguration.ts';
import {
  newLocalConfiguration, readInitialConfiguration, parseAiModelProfiles, type AiModelConfiguration,
  type AiModelProfile,
} from '../../../shared/domain/aiModelProfiles.ts';

export const aiModelProfilesKey = 'companion-correcteur:ollama-profiles:v1';

export const evaluationSelectionKey = 'companion-correcteur:evaluation-selected-profiles:v1';

export function readAiModelConfiguration(): AiModelConfiguration {
  try { return readInitialConfiguration(window.localStorage.getItem(EXPERT_CONFIGURATION_KEY)); }
  catch { return newLocalConfiguration; }
}

export function readAiModelProfiles(): AiModelProfile[] {
  try { return parseAiModelProfiles(window.localStorage.getItem(aiModelProfilesKey)); }
  catch { return []; }
}

export function readSelectedEvaluationProfileIds(): string[] {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(evaluationSelectionKey) || '[]');
    if (!Array.isArray(stored)) return [];
    const available = new Set(readAiModelProfiles().map((profile) => profile.id));
    return stored.filter((id): id is string => typeof id === 'string' && available.has(id)).slice(0, 3);
  } catch { return []; }
}
