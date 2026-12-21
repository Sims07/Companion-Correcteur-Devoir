import type { AssignmentProfile } from '../useAssignmentWorkspace.ts';
import { useEffect, useEffectEvent } from 'react';
import type { LocalCorrection } from '../../../correction/domain/localCorrection.ts';
import { availableBrowserPage, workspaceVisibility, type WorkspacePreferences } from '../../domain/workspaceVisibility.ts';
import { browserPageHash, parseBrowserPage } from '../../domain/browserNavigation.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function useBrowserNavigation({
  currentPage, workspaceRoute, services, evaluationWorkspace, teacherWorkspace, assignmentLifecycle,
  copyNavigator, archiveEditor, correctionProgress, correctionOverview, queueWorkspace, copyReview,
  copyPages,
}: Pick<WorkspaceBindings,
  'currentPage' | 'workspaceRoute' | 'services' | 'evaluationWorkspace' | 'teacherWorkspace' |
  'assignmentLifecycle' | 'copyNavigator' | 'archiveEditor' | 'correctionProgress' | 'correctionOverview' |
  'queueWorkspace' | 'copyReview' | 'copyPages'
>) {
  const { visibleBrowserPage, visibleBrowserHash } = currentPage;
  const {
    setWorkspacePreferences, setBrowserNavigationRequest, interfaceMode, restoringCopyRef,
    browserNavigationRequest, visibility, setInterfaceMode,
  } = workspaceRoute;
  const { workspacePreferencesStorage, archiveService } = services;
  const {
    evaluationWorkspaceStep, evaluationJourney, diagramLabView, biologyRadarOpen, radarAutoBusy,
    radarAutoRequest, setEvaluationWorkspaceStep, setEvaluationJourney, setDiagramLabView, setBiologyRadarOpen,
  } = evaluationWorkspace;
  const {
    setVoiceNotebookAssignmentId, setNotebookSession, setExpertGradebook, setShowAiSettings,
    setShowAssignmentsHome, assignmentProfiles, showAssignmentsHome, activeAssignmentId, showAiSettings,
    setTeacherStep, setShowCopyIntake, setCopyOverviewNotice,
  } = teacherWorkspace;
  const { switchAssignment } = assignmentLifecycle;
  const { startNextCopy, loadNextQueuedCopy } = copyNavigator;
  const { openArchivedCorrection } = archiveEditor;
  const { isAnalyzing } = correctionProgress;
  const { currentCopyId } = correctionOverview;
  const { currentBackgroundJobId, loadFullQueuedJob } = queueWorkspace;
  const { proposal, isFinalized, foregroundDraft, archivedCorrections } = copyReview;
  const { images } = copyPages;

  function updateWorkspacePreferences(preferences: WorkspacePreferences) {
    const nextVisibility = workspaceVisibility(preferences);
    const nextPage = availableBrowserPage(visibleBrowserPage, nextVisibility);
    setWorkspacePreferences(preferences);
    if (nextPage !== visibleBrowserPage) {
      // Follow the same route handling used for blocked deep links.
      window.history.replaceState(null, '', browserPageHash(nextPage));
      setBrowserNavigationRequest(nextPage);
    }
    return workspacePreferencesStorage.save(preferences);
  }

  const showingLabConfiguration = interfaceMode === 'diagnostic' && evaluationWorkspaceStep === 'configuration' &&
    (evaluationJourney !== 'diagrams' || diagramLabView === 'protocols') &&
    (evaluationJourney !== 'biology' || !biologyRadarOpen);
  // Auto batteries are sequenced by ScientificDiagramProtocolPanel. Keep its
  // instance alive through navigation, including the gap between batteries.
  const keepingScientificCampaign = radarAutoBusy || Boolean(radarAutoRequest);

  useEffect(() => {
    const onLocationChange = () => {
      // A single history traversal may emit both events. Do not start a
      // second full page read for the same in-flight copy route.
      if (restoringCopyRef.current !== window.location.hash) restoringCopyRef.current = null;
      setVoiceNotebookAssignmentId(null);
      const destination = parseBrowserPage(window.location.hash) ?? { kind: 'assignments' };
      if (destination.kind === 'teacher') {
        setNotebookSession(destination.notebook ? destination.assignmentId : undefined);
        if (destination.notebook) setExpertGradebook(true);
      }
      setBrowserNavigationRequest(destination);
    };
    // Existing links inside the rubric target headings with #anchor IDs. Do
    // not let these overwrite the app's #/route (and send the teacher home).
    // Preserve the familiar keyboard/scroll/focus behavior without URL changes.
    const onSectionAnchor = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      const link = event.target.closest<HTMLAnchorElement>('a[href^="#"]');
      const fragment = link?.getAttribute('href');
      if (!fragment || fragment.startsWith('#/') || event.defaultPrevented) return;
      event.preventDefault();
      let id: string;
      try { id = decodeURIComponent(fragment.slice(1)); } catch { return; }
      const target = document.getElementById(id);
      if (!target) return;
      let ancestor: HTMLElement | null = target.parentElement;
      while (ancestor) {
        if (ancestor instanceof HTMLDetailsElement) ancestor.open = true;
        ancestor = ancestor.parentElement;
      }
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      target.focus({ preventScroll: true });
    };
    document.addEventListener('click', onSectionAnchor, true);
    window.addEventListener('popstate', onLocationChange);
    window.addEventListener('hashchange', onLocationChange);
    return () => {
      document.removeEventListener('click', onSectionAnchor, true);
      window.removeEventListener('popstate', onLocationChange);
      window.removeEventListener('hashchange', onLocationChange);
    };
  }, [restoringCopyRef, setBrowserNavigationRequest, setExpertGradebook, setNotebookSession, setVoiceNotebookAssignmentId]);

  useEffect(() => {
    if (browserNavigationRequest) {
      if (availableBrowserPage(browserNavigationRequest, visibility) === browserNavigationRequest &&
          visibleBrowserHash === browserPageHash(browserNavigationRequest)) {
        setBrowserNavigationRequest(null);
      }
      return;
    }
    if (window.location.hash === visibleBrowserHash) return;
    // On the first load (or with a malformed route), do not create a useless
    // browser history entry for the empty/invalid location.
    const method = parseBrowserPage(window.location.hash) ? 'pushState' : 'replaceState';
    window.history[method](null, '', visibleBrowserHash);
  }, [visibleBrowserHash, browserNavigationRequest, visibility, setBrowserNavigationRequest]);

  // Navigation commands are effect events: they use the latest draft at the
  // time of the route transition without subscribing the route to all draft fields.
  const navigateAssignment = useEffectEvent((profile: AssignmentProfile) => switchAssignment(profile));
  const navigateNewCopy = useEffectEvent(() => startNextCopy({ forceNew: true }));
  const navigateQueuedCopy = useEffectEvent((id: string) => loadNextQueuedCopy(id));
  const navigateArchivedCopy = useEffectEvent((copy: LocalCorrection) => openArchivedCorrection(copy));

  useEffect(() => {
    const destination = browserNavigationRequest;
    if (!destination) return;
    const available = availableBrowserPage(destination, visibility);
    if (available !== destination) {
      window.history.replaceState(null, '', browserPageHash(available));
      setBrowserNavigationRequest(available);
      return;
    }
    if (visibleBrowserHash === browserPageHash(destination)) return;

    if (destination.kind === 'ai-settings') {
      setShowAiSettings(true);
      return;
    }
    if (destination.kind === 'assignments') {
      setInterfaceMode('teacher');
      setShowAiSettings(false);
      setShowAssignmentsHome(true);
      return;
    }
    if (destination.kind === 'observability') {
      setShowAiSettings(false);
      setShowAssignmentsHome(false);
      setInterfaceMode(destination.view);
      return;
    }
    if (destination.kind === 'evaluation') {
      setShowAiSettings(false);
      setShowAssignmentsHome(false);
      setInterfaceMode('diagnostic');
      setEvaluationWorkspaceStep(destination.step);
      if (destination.step !== 'dashboard' && destination.step !== 'campaigns') {
        setEvaluationJourney(destination.journey);
        setDiagramLabView(destination.view === 'biology-radar' ? 'protocols' : destination.view);
        setBiologyRadarOpen(destination.view === 'biology-radar');
      }
      return;
    }

    const profile = assignmentProfiles.find((entry) => entry.id === destination.assignmentId);
    if (!profile) {
      // A devoir may have been deleted since the link was created.
      setInterfaceMode('teacher');
      setShowAssignmentsHome(true);
      window.history.replaceState(null, '', '#/devoirs');
      setBrowserNavigationRequest(null);
      return;
    }
    if (interfaceMode !== 'teacher') { setInterfaceMode('teacher'); return; }
    if (showAssignmentsHome) { setShowAssignmentsHome(false); return; }
    if (activeAssignmentId !== profile.id) {
      if (isAnalyzing) {
        // The in-flight foreground copy must not be silently discarded.
        window.history.replaceState(null, '', visibleBrowserHash);
        setBrowserNavigationRequest(null);
        return;
      }
      navigateAssignment(profile);
      return;
    }
    if (showAiSettings) { setShowAiSettings(false); return; }

    if (destination.section === 'rubric') {
      setTeacherStep('rubric');
      setShowCopyIntake(false);
    } else if (destination.section === 'copies' || destination.section === 'add') {
      setTeacherStep('overview');
      setShowCopyIntake(destination.section === 'add');
    } else if (destination.section === 'new-copy') {
      if (currentCopyId) {
        // Follow the application's normal copy-switch workflow: save drafts,
        // rather than clearing a student's answer from React state.
        if (restoringCopyRef.current !== 'new-copy') {
          restoringCopyRef.current = 'new-copy';
          void navigateNewCopy().finally(() => { restoringCopyRef.current = null; });
        }
        return;
      }
      setShowCopyIntake(false);
      setTeacherStep('copy');
    } else if (destination.section === 'copy' && destination.copyId) {
      if (currentCopyId === destination.copyId) {
        setShowCopyIntake(false);
        setTeacherStep(currentBackgroundJobId || proposal || isFinalized ? 'review' : 'copy');
        return;
      }
      if (destination.copyId === 'current-copy') {
        if (!foregroundDraft.ready) return;
        if (images.length > 0) {
          setTeacherStep(proposal ? 'review' : 'copy');
          return;
        }
      } else {
        const copyRoute = browserPageHash(destination);
        if (restoringCopyRef.current !== copyRoute) {
          restoringCopyRef.current = copyRoute;
          void (async () => {
            const job = await loadFullQueuedJob(destination.copyId!);
            if (window.location.hash !== copyRoute) return;
            if (job?.assignmentId === destination.assignmentId) {
              await navigateQueuedCopy(job.id);
              return;
            }
            const summary = archivedCorrections.find((entry) => entry.id === destination.copyId);
            const archived = !summary || summary.imagesDeferred
              ? await archiveService.getCorrection?.(destination.copyId!) : summary;
            if (window.location.hash !== copyRoute) return;
            if (archived?.snapshot && archived.assignmentId === destination.assignmentId) {
              navigateArchivedCopy(archived);
              return;
            }
            throw new Error('Copie introuvable sur cet appareil.');
          })().catch(() => {
            if (window.location.hash !== copyRoute) return;
            setCopyOverviewNotice('Cette copie n’est plus disponible sur cet appareil.');
            setShowCopyIntake(false);
            setTeacherStep('overview');
            window.history.replaceState(null, '', browserPageHash({
              kind: 'teacher', assignmentId: destination.assignmentId, section: 'copies', notebook: destination.notebook,
            }));
            setBrowserNavigationRequest(null);
          }).finally(() => { if (restoringCopyRef.current === copyRoute) restoringCopyRef.current = null; });
        }
        return;
      }
      // The unsaved draft was not present in IndexedDB (e.g. it was removed).
      setCopyOverviewNotice('La copie en cours n’a pas pu être retrouvée.');
      setTeacherStep('overview');
      window.history.replaceState(null, '', browserPageHash({
        kind: 'teacher', assignmentId: destination.assignmentId, section: 'copies', notebook: destination.notebook,
      }));
      setBrowserNavigationRequest(null);
    }
  }, [setShowAssignmentsHome, browserNavigationRequest, visibleBrowserHash, visibility, interfaceMode, showAssignmentsHome, activeAssignmentId, assignmentProfiles, isAnalyzing, showAiSettings, currentCopyId, proposal, isFinalized, currentBackgroundJobId, foregroundDraft.ready, images.length, archivedCorrections, archiveService, loadFullQueuedJob, setBrowserNavigationRequest, setShowAiSettings, setInterfaceMode, setEvaluationWorkspaceStep, setEvaluationJourney, setDiagramLabView, setBiologyRadarOpen, setTeacherStep, setShowCopyIntake, restoringCopyRef, setCopyOverviewNotice]);

  return {
    showingLabConfiguration, keepingScientificCampaign, updateWorkspacePreferences,
  };
}
