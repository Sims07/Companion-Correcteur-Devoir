import { restoredModelId } from '../../../evaluation/ui/components/ScientificDiagramRadar.tsx';
import { AppVersionBadge } from '../../../shared/ui/components/AppVersionBadge.tsx';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function ApplicationHeader({
  notebookControls, workspaceRoute, operationStop, correctionProgress, teacherWorkspace, copyNavigator,
  copyReview, copyPages, evaluationWorkspace, correctionOverview,
}: Pick<WorkspaceBindings,
  'notebookControls' | 'workspaceRoute' | 'operationStop' | 'correctionProgress' | 'teacherWorkspace' |
  'copyNavigator' | 'copyReview' | 'copyPages' | 'evaluationWorkspace' | 'correctionOverview'
>) {
  const { compactNotebook, notifications, stopCorrections } = notebookControls;
  const { interfaceMode, setInterfaceMode, visibility, setShowWorkspaceSettings } = workspaceRoute;
  const { activeQueueCopy, processingCopy } = operationStop;
  const { isAnalyzing } = correctionProgress;
  const {
    setShowAssignmentsHome, setShowAiSettings, setTeacherStep, showAiSettings, setVoiceNotebookAssignmentId,
  } = teacherWorkspace;
  const { loadNextQueuedCopy } = copyNavigator;
  const { proposal, studentLabel } = copyReview;
  const { images } = copyPages;
  const { setEvaluationWorkspaceStep, laboratoryHomeStep, setDashboardModel } = evaluationWorkspace;
  const { setNetworkInitialFilter } = correctionOverview;

  return <>
      {!compactNotebook && <header className="topbar">
        <div className="brand-mark" aria-hidden="true">CC</div>
        <div><p className="eyebrow">ASSISTANT PÉDAGOGIQUE</p><h1>Compagnon Correcteur de Devoirs</h1></div>
        <AppVersionBadge />
        <div className="topbar-actions">{notifications}{stopCorrections}{interfaceMode === 'teacher' && (activeQueueCopy || isAnalyzing) && <button type="button" className="teacher-processing-copy-link" onClick={() => { setShowAssignmentsHome(false); setShowAiSettings(false); if (activeQueueCopy) void loadNextQueuedCopy(activeQueueCopy.id); else setTeacherStep(proposal ? 'review' : 'copy'); }}><span aria-hidden="true">◌</span> {activeQueueCopy ? (processingCopy ? 'Copie en cours' : 'Préparation de la copie') : 'Copie en cours'} : {activeQueueCopy?.label || studentLabel || images[0]?.fileName || 'Copie sans nom'} <span aria-hidden="true">→</span></button>}<nav className="view-switch" aria-label="Navigation principale">
          <button type="button" className={interfaceMode === 'teacher' && !showAiSettings ? 'view-switch-button active' : 'view-switch-button'}
            aria-current={interfaceMode === 'teacher' && !showAiSettings ? 'page' : undefined}
            onClick={() => { setVoiceNotebookAssignmentId(null); setShowAiSettings(false); setShowAssignmentsHome(true); setInterfaceMode('teacher'); }}>{visibility.laboratory ? 'Mes devoirs' : 'Mon carnet de notes'}</button>
          <button type="button" className={showAiSettings ? 'view-switch-button active' : 'view-switch-button'}
            aria-current={showAiSettings ? 'page' : undefined}
            onClick={() => setShowAiSettings(true)}>Réglages IA</button>
          {visibility.laboratory && <button type="button" className={!showAiSettings && interfaceMode === 'diagnostic' ? 'view-switch-button active' : 'view-switch-button'}
            aria-current={!showAiSettings && interfaceMode === 'diagnostic' ? 'page' : undefined}
            aria-label="Laboratoire" title="Laboratoire"
            onClick={() => { setShowAiSettings(false); setShowAssignmentsHome(false); setInterfaceMode('diagnostic'); setEvaluationWorkspaceStep(laboratoryHomeStep); setDashboardModel(restoredModelId()); }}>
            <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M9 3h6m-5 0v7l-6 8a2 2 0 0 0 1.6 3h12.8a2 2 0 0 0 1.6-3l-6-8V3M7 15h10" /></svg>
            Laboratoire
          </button>}
          {visibility.observability && <button type="button" className={!showAiSettings && (interfaceMode === 'observability' || interfaceMode === 'debug') ? 'view-switch-button active' : 'view-switch-button'}
            aria-current={!showAiSettings && (interfaceMode === 'observability' || interfaceMode === 'debug') ? 'page' : undefined}
            onClick={() => { setShowAiSettings(false); setShowAssignmentsHome(false); setNetworkInitialFilter('all'); setInterfaceMode('debug'); }}>Suivi & diagnostic</button>}
          <button type="button" className="view-switch-button" onClick={() => setShowWorkspaceSettings(true)}>Paramètres généraux</button>
        </nav>
        </div>
      </header>}
  </>;
}
