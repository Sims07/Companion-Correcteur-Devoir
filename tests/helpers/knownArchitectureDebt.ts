/** Exact legacy imports observed on main 6ed00a6 (2026-12-02).
 * This is a debt inventory, not an exemption for files or directories.
 * Never add an entry to make a new dependency pass. Remove each resolved edge
 * in the same PR that repairs it. See docs/architecture.md.
 */
export const knownArchitectureDebt: readonly string[] = [
  "correction/application/rubricAuditTask.ts -> ../adapters/ai/rubricAuditOllama.ts",
  "correction/ports/gradeDiagramImages.ts -> ../../shared/adapters/image/arrowContext.ts",
  "correction/ports/gradeDiagramImages.ts -> ../../shared/adapters/image/resizeVisionImage.ts",
  "evaluation/adapters/storage/experimentalLabRepository.ts -> ../../application/experimentalCorrection.ts",
  "evaluation/application/controlledVisualTrialTask.ts -> ../../shared/adapters/ai/lmStudioDiagramChat.ts",
  "evaluation/application/evaluateLogprobRadar.ts -> ../../shared/adapters/image/resizeVisionImage.ts",
  "evaluation/application/responsesCompatibility.ts -> ../../shared/adapters/ai/lmStudioDiagramZoom.ts",
  "evaluation/application/sharedResponsesMicrotest.ts -> ../../shared/adapters/ai/lmStudioDiagramZoom.ts",
  "evaluation/application/visualLogprobPilot.ts -> ../../shared/adapters/ai/currentFetch.ts",
  "evaluation/application/visualLogprobPilot.ts -> ../../shared/adapters/ai/visualLogprobTransport.ts",
  "evaluation/ports/experimentalLabRepository.ts -> ../application/experimentalCorrection.ts",
  "evaluation/ui/components/LocalArrowExperiment.tsx -> ../../../shared/adapters/image/arrowContext.ts",
  "evaluation/ui/components/ZoomWitnessPanel.tsx -> ../../../shared/adapters/ai/lmStudioDiagramZoom.ts",
  "evaluation/ui/components/ZoomWitnessPanel.tsx -> ../../../shared/adapters/image/cropOriginalDiagram.ts",
  "evaluation/ui/components/zoomWitness.ts -> ../../../shared/adapters/image/cropOriginalDiagram.ts",
  "shared/domain/adaptiveDiagramZoom.ts -> ../adapters/image/cropOriginalDiagram.ts",
  "shared/ui/useScientificDiagramDraft.ts -> ../adapters/storage/scientificDiagramDraft.ts",
  "shell/domain/gradingObservability.ts -> ../../shared/ports/gradingDiagnostics.ts",
  "shell/domain/networkErrorExport.ts -> ../../shared/ports/gradingDiagnostics.ts",
  "shell/ui/BackupRestorePanel.tsx -> ../../correction/adapters/storage/operationalConfiguration.ts",
  "shell/ui/BackupRestorePanel.tsx -> ../../shared/adapters/storage/largeBackupError.ts",
  "shell/ui/BackupRestorePanel.tsx -> ../../shared/adapters/storage/largeBackupStream.ts",
  "shell/ui/BackupRestorePanel.tsx -> ../../shared/adapters/storage/largeBackupWorkerClient.ts",
  "shell/ui/BackupRestorePanel.tsx -> ../../shared/adapters/storage/localBackup.ts",
  "shell/ui/DeveloperToolsNavigation.tsx -> ../../shared/adapters/network/networkInspector.ts",
  "shell/ui/GradingDiagnosticsPanel.tsx -> ../../shared/adapters/network/gradingHistory.ts",
  "shell/ui/GradingDiagnosticsPanel.tsx -> ../../shared/adapters/network/networkInspector.ts",
  "shell/ui/NetworkInspector.tsx -> ../../shared/adapters/network/gradingHistory.ts",
  "shell/ui/NetworkInspector.tsx -> ../../shared/adapters/network/networkInspector.ts",
  "shell/ui/StorageUsagePanel.tsx -> ../../shared/adapters/storage/storagePersistence.ts"
];
