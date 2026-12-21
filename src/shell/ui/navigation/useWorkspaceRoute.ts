import { useEffect, useMemo, useRef, useState } from 'react';
import { availableBrowserPage, workspaceVisibility } from '../../domain/workspaceVisibility.ts';
import { parseBrowserPage, type BrowserPage } from '../../domain/browserNavigation.ts';
import { inactiveDiagramLabArchive } from '../laboratory/inactiveDiagramLabArchive.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function useWorkspaceRoute({ services }: Pick<WorkspaceBindings, 'services'>) {
  const { diagramLabArchive, workspacePreferencesStorage } = services;

  const diagramArchive = diagramLabArchive ?? inactiveDiagramLabArchive;
  const [workspacePreferences, setWorkspacePreferences] = useState(() => workspacePreferencesStorage.read());
  const [showWorkspaceSettings, setShowWorkspaceSettings] = useState(false);
  useEffect(() => { workspacePreferencesStorage.save(workspacePreferencesStorage.read()); }, [workspacePreferencesStorage]);
  const visibility = useMemo(() => workspaceVisibility(workspacePreferences), [workspacePreferences]);
  const [interfaceMode, setInterfaceMode] = useState<'teacher' | 'diagnostic' | 'debug' | 'observability'>(() => {
    const initial = parseBrowserPage(window.location.hash);
    const page = initial && availableBrowserPage(initial, visibility);
    return page?.kind === 'evaluation' ? 'diagnostic' : page?.kind === 'observability' ? page.view : 'teacher';
  });
  const inLaboratory = interfaceMode === 'diagnostic';
  // A route request stays pending until the matching view has been restored.
  // This prevents intermediate React updates from rewriting browser history.
  const [browserNavigationRequest, setBrowserNavigationRequest] = useState<BrowserPage | null>(
    () => parseBrowserPage(window.location.hash));
  const restoringCopyRef = useRef<string | null>(null);
  const [error, setError] = useState('');

  return {
    interfaceMode, inLaboratory, visibility, diagramArchive, setError, setInterfaceMode,
    browserNavigationRequest, setBrowserNavigationRequest, setWorkspacePreferences, restoringCopyRef,
    setShowWorkspaceSettings, error, showWorkspaceSettings, workspacePreferences,
  };
}
