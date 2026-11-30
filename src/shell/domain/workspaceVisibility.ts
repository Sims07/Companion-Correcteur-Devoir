import type { BrowserPage } from './browserNavigation.ts';

export type WorkspacePreferences = {
  laboratory: boolean;
  radar: boolean;
  observability: boolean;
};

export const DEFAULT_WORKSPACE_PREFERENCES: Readonly<WorkspacePreferences> = {
  laboratory: true,
  radar: true,
  observability: true,
};

export function normalizeWorkspacePreferences(value: unknown): WorkspacePreferences {
  const stored = value as Partial<WorkspacePreferences> | null;
  const defaults = DEFAULT_WORKSPACE_PREFERENCES;
  return {
    laboratory: typeof stored?.laboratory === 'boolean' ? stored.laboratory : defaults.laboratory,
    radar: typeof stored?.radar === 'boolean' ? stored.radar : defaults.radar,
    observability: typeof stored?.observability === 'boolean' ? stored.observability : defaults.observability,
  };
}

export function workspaceVisibility(preferences: WorkspacePreferences) {
  return {
    laboratory: preferences.laboratory,
    radar: preferences.laboratory && preferences.radar,
    observability: preferences.laboratory && preferences.observability,
  };
}

export function availableBrowserPage(page: BrowserPage, visibility: ReturnType<typeof workspaceVisibility>): BrowserPage {
  if (page.kind === 'observability' && !visibility.observability) return { kind: 'assignments' };
  if (page.kind !== 'evaluation') return page;
  if (!visibility.laboratory) return { kind: 'assignments' };
  if (!visibility.radar && (page.step === 'dashboard' ||
    (page.step === 'configuration' && (page.view === 'radar' || page.view === 'biology-radar')))) {
    return { kind: 'evaluation', step: 'campaigns', journey: 'diagrams', view: 'protocols' };
  }
  return page;
}
