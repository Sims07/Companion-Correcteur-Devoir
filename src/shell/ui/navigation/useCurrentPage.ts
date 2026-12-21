import { useNavigationPerformance } from '../useNavigationPerformance.ts';
import { useEffect } from 'react';
import { appBrowserPage, browserPageHash, parseBrowserPage, type BrowserPage } from '../../domain/browserNavigation.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function useCurrentPage({ teacherWorkspace, workspaceRoute, correctionOverview, evaluationWorkspace }: Pick<WorkspaceBindings,
  'teacherWorkspace' | 'workspaceRoute' | 'correctionOverview' | 'evaluationWorkspace'
>) {
  const {
    showAssignmentsHome, activeAssignmentId, showAiSettings, teacherStep, showCopyIntake, lastTeacherPages,
  } = teacherWorkspace;
  const { interfaceMode, browserNavigationRequest } = workspaceRoute;
  const { currentCopyId, inNotebookSession } = correctionOverview;
  const { evaluationWorkspaceStep, evaluationJourney, diagramLabView, biologyRadarOpen } = evaluationWorkspace;

  const showingAssignmentLanding = showAssignmentsHome || !activeAssignmentId;
  const visibleBrowserPage: BrowserPage = showAiSettings ? { kind: 'ai-settings' } : appBrowserPage({
    interfaceMode, showAssignmentsHome: showingAssignmentLanding, activeAssignmentId, teacherStep,
    showCopyIntake, currentCopyId, notebook: inNotebookSession, evaluationWorkspaceStep, evaluationJourney,
    diagramLabView, biologyRadarOpen,
  });
  const visibleBrowserHash = browserPageHash(visibleBrowserPage);
  useNavigationPerformance(visibleBrowserHash);

  useEffect(() => {
    if (browserNavigationRequest) return;
    const page = parseBrowserPage(visibleBrowserHash);
    if (page?.kind === 'teacher') lastTeacherPages.current.set(page.assignmentId, page);
  }, [visibleBrowserHash, browserNavigationRequest, lastTeacherPages]);

  return {
    visibleBrowserPage, visibleBrowserHash, showingAssignmentLanding,
  };
}
