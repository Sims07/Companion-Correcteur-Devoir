import { normalizeWorkspacePreferences, type WorkspacePreferences } from '../../domain/workspaceVisibility.ts';

export const WORKSPACE_PREFERENCES_KEY = 'companion:workspace-visibility:v1';

const TEACHER_DEFAULT = { laboratory: false, radar: true, observability: true };
const legacyDataKeys = [
  'companion-correcteur:assignments:v1', 'companion-correcteur:assignment-title:v1',
  'companion-correcteur:ollama-configuration:v1', 'companion-correcteur:ollama-profiles:v1',
  'companion:biology-teacher-radar:v1', 'companion-correcteur:notifications:v1',
];

export function readWorkspacePreferences(): WorkspacePreferences {
  try {
    const stored = localStorage.getItem(WORKSPACE_PREFERENCES_KEY);
    if (stored) return normalizeWorkspacePreferences(JSON.parse(stored));
    if (legacyDataKeys.some(key => localStorage.getItem(key) !== null)) return normalizeWorkspacePreferences(null);
    return { ...TEACHER_DEFAULT };
  } catch {
    return normalizeWorkspacePreferences(null);
  }
}

export function saveWorkspacePreferences(preferences: WorkspacePreferences): boolean {
  try {
    localStorage.setItem(WORKSPACE_PREFERENCES_KEY, JSON.stringify(preferences));
    return true;
  } catch {
    return false;
  }
}
