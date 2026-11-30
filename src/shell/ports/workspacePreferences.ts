import type { WorkspacePreferences } from '../domain/workspaceVisibility.ts';

export interface WorkspacePreferencesStorage {
  read(): WorkspacePreferences;
  save(preferences: WorkspacePreferences): boolean;
}
