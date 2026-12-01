// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { browserPageHash, parseBrowserPage } from '../../src/shell/domain/browserNavigation.ts';
import { availableBrowserPage, workspaceVisibility } from '../../src/shell/domain/workspaceVisibility.ts';
import {
  readWorkspacePreferences, saveWorkspacePreferences, WORKSPACE_PREFERENCES_KEY,
} from '../../src/shell/adapters/storage/workspacePreferences.ts';
import { createLocalBackup, parseLocalBackup, restoreLocalBackup } from '../../src/shared/adapters/storage/localBackup.ts';

describe('workspace visibility preferences', () => {
  beforeEach(() => localStorage.clear());

  it('starts fresh installations in teacher mode and accepts legacy partial settings', () => {
    const defaults = { laboratory: true, radar: true, observability: true };
    expect(readWorkspacePreferences()).toEqual({ ...defaults, laboratory: false });
    localStorage.setItem(WORKSPACE_PREFERENCES_KEY, '{invalid');
    expect(readWorkspacePreferences()).toEqual(defaults);
    localStorage.setItem(WORKSPACE_PREFERENCES_KEY, JSON.stringify({ radar: false, observability: 'false' }));
    expect(readWorkspacePreferences()).toEqual({ ...defaults, radar: false });
  });

  it('remembers independent preferences while the laboratory is disabled', () => {
    expect(saveWorkspacePreferences({ laboratory: false, radar: false, observability: true })).toBe(true);
    const preferences = readWorkspacePreferences();
    expect(workspaceVisibility(preferences)).toEqual({ laboratory: false, radar: false, observability: false });
    saveWorkspacePreferences({ ...preferences, laboratory: true });
    expect(workspaceVisibility(readWorkspacePreferences())).toEqual({ laboratory: true, radar: false, observability: true });
  });

  it.each([
    ['#/evaluation/dashboard', '#/evaluation/campaigns', '#/devoirs'],
    ['#/evaluation/diagrams/configuration/radar', '#/evaluation/campaigns', '#/devoirs'],
    ['#/evaluation/biology/configuration/biology-radar', '#/evaluation/campaigns', '#/devoirs'],
    ['#/evaluation/diagrams/configuration/history', '#/evaluation/diagrams/configuration/history', '#/devoirs'],
    ['#/suivi', '#/devoirs', '#/devoirs'],
    ['#/reseau', '#/devoirs', '#/devoirs'],
    ['#/devoir/assignment-default/copies', '#/devoir/assignment-default/copies', '#/devoir/assignment-default/copies'],
  ])('resolves %s in both modes', (route, limitedLab, teacher) => {
    const destination = parseBrowserPage(route)!;
    const lab = { laboratory: true, radar: false, observability: false };
    expect(browserPageHash(availableBrowserPage(destination, workspaceVisibility(lab)))).toBe(limitedLab);
    expect(browserPageHash(availableBrowserPage(destination, workspaceVisibility({ ...lab, laboratory: false })))).toBe(teacher);
  });

  it('round-trips preferences through local backups and accepts earlier backups', async () => {
    localStorage.setItem('companion-correcteur:assignment-title:v1', 'Ancien devoir');
    const legacy = await createLocalBackup();
    const preferences = { laboratory: false, radar: true, observability: false };
    saveWorkspacePreferences(preferences);
    const backup = parseLocalBackup(JSON.stringify(await createLocalBackup()));
    localStorage.clear();
    await restoreLocalBackup(legacy, 'update');
    expect(localStorage.getItem('companion-correcteur:assignment-title:v1')).toBe('Ancien devoir');
    expect(readWorkspacePreferences().laboratory).toBe(true);
    await restoreLocalBackup(backup, 'update');
    expect(readWorkspacePreferences()).toEqual(preferences);
    await restoreLocalBackup(legacy, 'update');
    expect(readWorkspacePreferences()).toEqual(preferences);
  });
});
