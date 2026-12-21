import { useScopedArchive } from '../useScopedArchive.ts';
import { useCallback, useEffect } from 'react';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function useRadarHistory({ workspaceRoute, evaluationWorkspace }: Pick<WorkspaceBindings, 'workspaceRoute' | 'evaluationWorkspace'>) {
  const { diagramArchive, interfaceMode } = workspaceRoute;
  const {
    setDiagramHistoryError, evaluationWorkspaceStep, diagramHistoryRevision, evaluationJumpTarget,
    evaluationJourney, setEvaluationJumpTarget, evaluationBiologyScenario,
  } = evaluationWorkspace;

  const loadDashboardHistory = useCallback(() => diagramArchive.list(), [diagramArchive]);
  const dashboardHistoryError = useCallback((cause: unknown) => setDiagramHistoryError(String(cause)), [setDiagramHistoryError]);
  const { rows: dashboardEntries } = useScopedArchive(
    interfaceMode === 'diagnostic' && ['dashboard', 'campaigns'].includes(evaluationWorkspaceStep),
    loadDashboardHistory, dashboardHistoryError, diagramHistoryRevision);

  useEffect(() => {
    if (interfaceMode !== 'diagnostic' || !evaluationJumpTarget) return;
    const frame = window.requestAnimationFrame(() => {
      const fallbackId = evaluationJourney === 'diagrams'
        ? 'evaluation-diagram-workspace' : evaluationJourney === 'biology'
          ? 'evaluation-biology-workspace' : 'evaluation-results';
      const target = document.getElementById(evaluationJumpTarget)
        ?? document.getElementById(evaluationJumpTarget.replace(/-results$/, '-launch'))
        ?? document.getElementById(fallbackId);
      if (target) {
        let ancestor: HTMLElement | null = target;
        while (ancestor) {
          if (ancestor instanceof HTMLDetailsElement) ancestor.open = true;
          ancestor = ancestor.parentElement;
        }
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      setEvaluationJumpTarget(null);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [interfaceMode, evaluationJumpTarget, evaluationWorkspaceStep, evaluationJourney, evaluationBiologyScenario, setEvaluationJumpTarget]);

  return {
    dashboardEntries,
  };
}
