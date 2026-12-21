import { NotificationCenter } from '../../../shared/ui/components/NotificationCenter.tsx';
import { Button } from '../../../shared/ui/design-system/index.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function createNotebookActions({
  correctionOverview, workspaceRoute, gradebook, teacherWorkspace, rubricView, currentPage,
  evaluationMonitor, operationStop, correctionProgress,
}: Pick<WorkspaceBindings,
  'correctionOverview' | 'workspaceRoute' | 'gradebook' | 'teacherWorkspace' | 'rubricView' | 'currentPage' |
  'evaluationMonitor' | 'operationStop' | 'correctionProgress'
>) {
  const { inNotebookSession } = correctionOverview;
  const { interfaceMode, visibility, setShowWorkspaceSettings } = workspaceRoute;
  const { showingWorkspaceContent, voiceNotebookVisible, gradebookView } = gradebook;
  const { teacherStep, showAiSettings } = teacherWorkspace;
  const { assistedRubric } = rubricView;
  const { showingAssignmentLanding } = currentPage;
  const { openNotification } = evaluationMonitor;
  const { hasRunningCorrections, stopCurrentOperations } = operationStop;
  const { isStoppingOperation } = correctionProgress;

  const notebookWorkspace = inNotebookSession && interfaceMode === 'teacher' && showingWorkspaceContent;
  const notebookOverview = notebookWorkspace && teacherStep === 'overview';
  const notebookDetail = notebookWorkspace && !notebookOverview && !assistedRubric;
  const compactNotebook = interfaceMode === 'teacher' && !showAiSettings
    && ((voiceNotebookVisible && gradebookView) || notebookWorkspace
      || (!visibility.laboratory && (showingAssignmentLanding || assistedRubric)));
  const notifications = <NotificationCenter onNavigate={openNotification}
    showEvaluation={visibility.laboratory} showDiagnostic={visibility.observability} />;
  const stopCorrections = hasRunningCorrections && <button type="button" className="context-stop-button topbar-stop-button"
    aria-label="Arrêter les corrections en cours" title="Interrompre les corrections en cours" disabled={isStoppingOperation}
    onClick={() => { void stopCurrentOperations(); }}>{isStoppingOperation ? 'Arrêt en cours…' : 'Arrêter'}</button>;
  const notebookActions = compactNotebook ? <div className="gb-notebook-actions" role="group" aria-label="Outils du carnet">
    {stopCorrections}
    <Button variant="quiet" className="gb-settings-button" aria-label="Paramètres généraux" title="Paramètres généraux"
      onClick={() => setShowWorkspaceSettings(true)}>
      <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
        strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <path d="M10 3h4l.5 2.5 1.8 1 2.4-.8 2 3.4-1.9 1.7v2.4l1.9 1.7-2 3.4-2.4-.8-1.8 1-.5 2.5h-4l-.5-2.5-1.8-1-2.4.8-2-3.4 1.9-1.7v-2.4L3.3 9.1l2-3.4 2.4.8 1.8-1z" />
        <circle cx="12" cy="12" r="3" />
      </svg>
    </Button>
    {notifications}
  </div> : undefined;

  return {
    notebookWorkspace, notebookDetail, notebookOverview, notebookActions, compactNotebook, notifications,
    stopCorrections,
  };
}
