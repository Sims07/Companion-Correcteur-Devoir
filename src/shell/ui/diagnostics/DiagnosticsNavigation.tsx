import { lazy, Suspense } from 'react';
import { downloadScientificDiagramJson } from '../../../evaluation/ui/components/ScientificDiagramProtocolPanel.tsx';
import { DeveloperToolsNavigation, type DeveloperTool } from '../DeveloperToolsNavigation.tsx';
import { Button } from '../../../shared/ui/design-system/index.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

const NetworkInspector = lazy(() => import('../NetworkInspector.tsx').then(module => ({ default: module.NetworkInspector })));

export function DiagnosticsNavigation({
  teacherWorkspace, workspaceRoute, diagnosticHistory, correctionOverview, evaluationWorkspace,
  operationStop, correctionProgress,
}: Pick<WorkspaceBindings,
  'teacherWorkspace' | 'workspaceRoute' | 'diagnosticHistory' | 'correctionOverview' | 'evaluationWorkspace' |
  'operationStop' | 'correctionProgress'
>) {
  const {
    showAiSettings, setShowAiSettings, setShowAssignmentsHome, assignmentRemovalError,
  } = teacherWorkspace;
  const { interfaceMode, setInterfaceMode } = workspaceRoute;
  const { observabilityRecords } = diagnosticHistory;
  const { setNetworkInitialFilter, networkInitialFilter } = correctionOverview;
  const {
    diagramFixtureReport, diagramProtocolReport, diagramSensitivityReport, diagramBlindGraphReport,
  } = evaluationWorkspace;
  const { hasRunningCorrections, stopCurrentOperations } = operationStop;
  const { isStoppingOperation } = correctionProgress;

  return <>
      {!showAiSettings && interfaceMode !== 'teacher' && <DeveloperToolsNavigation activeTool={interfaceMode} traces={observabilityRecords} onNavigate={(tool: DeveloperTool) => { setShowAiSettings(false); setShowAssignmentsHome(false); if (tool === 'debug') setNetworkInitialFilter('all'); setInterfaceMode(tool); }} />}
      {!showAiSettings && interfaceMode !== 'teacher' && (diagramFixtureReport || diagramProtocolReport || diagramSensitivityReport || diagramBlindGraphReport) && <section className="diagram-protocol-export-strip" aria-label="Rapports des schémas scientifiques">
        <details className="diagram-protocol-export-details">
          <summary>Rapports de schémas disponibles · afficher les exports</summary>
          <div className="diagram-protocol-export-actions">
          {diagramFixtureReport && <Button variant="secondary" onClick={() => downloadScientificDiagramJson(diagramFixtureReport, 'companion-schemas-scientifiques.json')}>
            Exporter les schémas testés ({diagramFixtureReport.cases.reduce((sum, item) => sum + item.experiments.length, 0)} passage{diagramFixtureReport.cases.reduce((sum, item) => sum + item.experiments.length, 0) === 1 ? '' : 's'})
          </Button>}
          {diagramBlindGraphReport && <Button variant="secondary" onClick={() => downloadScientificDiagramJson(diagramBlindGraphReport, 'companion-graphe-visuel.json')}>
            Exporter l’observation indépendante ({diagramBlindGraphReport.cases.reduce((sum, item) => sum + item.experiments.length, 0)} passage(s))
          </Button>}
          {diagramSensitivityReport && <Button variant="secondary" onClick={() => downloadScientificDiagramJson(diagramSensitivityReport, 'companion-sensibilite-semantique.json')}>
            Exporter la sensibilité sémantique ({diagramSensitivityReport.cases.reduce((sum, item) => sum + item.experiments.length, 0)} passage(s))
          </Button>}
          {diagramProtocolReport && <Button variant="secondary" onClick={() => downloadScientificDiagramJson(diagramProtocolReport, 'companion-protocole-schema-scientifique.json')}>
            Exporter le schéma personnel ({diagramProtocolReport.experiments.length} passage{diagramProtocolReport.experiments.length === 1 ? '' : 's'})
          </Button>}
          </div>
        </details>
      </section>}
      {!showAiSettings && interfaceMode === 'debug' && <Suspense fallback={<p role="status">Chargement…</p>}><NetworkInspector initialFilter={networkInitialFilter} hasRunningCorrections={hasRunningCorrections} isStoppingCorrections={isStoppingOperation} onStopCorrections={() => { void stopCurrentOperations(); }} /></Suspense>}
      {assignmentRemovalError && <p role="alert">{assignmentRemovalError}</p>}
  </>;
}
