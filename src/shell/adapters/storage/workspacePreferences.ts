import { normalizeWorkspacePreferences, type WorkspacePreferences } from '../../domain/workspaceVisibility.ts';

export const WORKSPACE_PREFERENCES_KEY = 'companion:workspace-visibility:v1';

export function readWorkspacePreferences(): WorkspacePreferences {
  try {
    return normalizeWorkspacePreferences(JSON.parse(localStorage.getItem(WORKSPACE_PREFERENCES_KEY) ?? 'null'));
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
