import './instrumentation.ts';
import { createGradebook } from './correction/adapters/workbook/createGradebook.ts';
import { createVoiceDictationPreferences } from './correction/adapters/storage/voiceDictationPreferences.ts';
import { createVoiceNotebookStorage } from './correction/adapters/storage/voiceNotebook.ts';
import { createVoiceNotebookTransport, suggestVoiceWorkbookColumns } from './correction/adapters/ai/voiceNotebook.ts';
import { radarPromotionStorage } from './evaluation/adapters/storage/radarPromotions.ts';
import { publicationCatalogue } from './evaluation/adapters/storage/publicationCatalogue.ts';
import { RubricAuditProvider } from './correction/ui/RubricAuditContext.tsx';
import { auditRubricWithOllama } from './correction/adapters/ai/rubricAuditOllama.ts';
import { ScientificDiagramDraftProvider } from './shared/ui/ScientificDiagramDraftContext.tsx';
import { loadScientificDiagramDraft, saveScientificDiagramDraft, clearScientificDiagramDraft } from './shared/adapters/storage/scientificDiagramDraft.ts';
import { ExperimentTransportsProvider } from './evaluation/ui/ExperimentTransportsContext.tsx';
import { sendLmStudioDiagramTurn } from './shared/adapters/ai/lmStudioDiagramChat.ts';
import { sendLmStudioZoomDiagramTurn } from './shared/adapters/ai/lmStudioDiagramZoom.ts';
import { readArrowPixels } from './shared/adapters/image/arrowContext.ts';
import { BrowserOperationsProvider } from './shell/ui/BrowserOperationsContext.tsx';
import type { BrowserOperations } from './shell/ports/browserOperations.ts';
import { clearNetworkHistory, getNetworkInspectorStatus, isNetworkCaptureEnabled, loadAiWaveHistory, loadNetworkHistory, networkInspectorEvent, setNetworkCaptureEnabled } from './shared/adapters/network/networkInspector.ts';
import { loadGradingHistory } from './shared/adapters/network/gradingHistory.ts';
import { createLocalBackup, parseLocalBackup, restoreLocalBackup, summarizeLocalBackup } from './shared/adapters/storage/localBackup.ts';
import { restoreInspectedBackupSettings } from './shared/adapters/storage/largeBackupStream.ts';
import { inspectLargeBackupInWorker, restoreLargeBackupInWorker } from './shared/adapters/storage/largeBackupWorkerClient.ts';
import { describeLargeBackupFailure } from './shared/adapters/storage/largeBackupError.ts';
import { requestPersistentStorage } from './shared/adapters/storage/storagePersistence.ts';
import { experimentalLabRepository } from './evaluation/adapters/storage/experimentalLabRepository.ts';
import { publishedExecutionProfileStorage } from './evaluation/adapters/storage/publishedExecutionProfileStorage.ts';
import { operationalConfigurationStorage, migrateOperationalBackupSettings } from './correction/adapters/storage/operationalConfiguration.ts';
import { discoverCompatibleModels } from './shared/adapters/ai/compatibleModelDiscovery.ts';
import './pwa/registerServiceWorker.ts';
import { prepareQuestionContracts } from './correction/adapters/ai/contractPreparation.ts';
import { createEvaluationVisionService } from './evaluation/application/evaluationVisionService.ts';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './shell/ui/App.tsx';
import { readWorkspacePreferences, saveWorkspacePreferences } from './shell/adapters/storage/workspacePreferences.ts';
import { LocalMemoryCompanion } from './correction/ui/LocalMemoryCompanion.tsx';
import { installLocalMemoryFetchBridge } from './correction/adapters/ai/localMemoryFetchBridge.ts';
import { probeVisualChoice } from './shared/adapters/ai/visualChoiceTransport.ts';
import { probeVisualLogprobs } from './shared/adapters/ai/visualLogprobTransport.ts';
import type { VisualLogprobProbe } from './shared/ports/visualLogprobProbe.ts';
import { currentFetch } from './shared/adapters/ai/currentFetch.ts';
import { unloadPilotOllamaModels } from './evaluation/adapters/ai/pilotOllamaMemory.ts';
import { IndexedDbBackgroundCorrectionRepository, IndexedDbLocalCorrectionRepository } from './correction/adapters/storage/correctionRepository.ts';
import { IndexedDbModelEvaluationRepository } from './evaluation/adapters/storage/evaluationRepository.ts';
import { IndexedDbStorageDiagnosticsRepository } from './shared/adapters/storage/indexedDbStorageDiagnostics.ts';
import { IndexedDbDiagramLabArchiveRepository } from './evaluation/adapters/storage/diagramLabArchive.ts';
import { createStorageDiagnosticsService } from './shared/application/storageDiagnosticsService.ts';
import { createLocalCorrectionService } from './correction/application/localCorrectionService.ts';
import { createModelEvaluationService } from './evaluation/application/modelEvaluationService.ts';
import { createBackgroundCorrectionService } from './correction/application/backgroundCorrectionService.ts';
import { createCorrectionWorkspaceService } from './correction/application/correctionWorkspaceService.ts';
import { createScientificDiagramAnalysisService } from './correction/application/scientificDiagramAnalysisService.ts';
import { createOpenAiScientificDiagramAnalyzer } from './correction/adapters/ai/openAiScientificDiagramAnalyzer.ts';
import { generateCopyAnnotations } from './correction/adapters/ai/generateCopyAnnotations.ts';
import { readRubricPdfDirectly } from './correction/adapters/ai/directRubricReader.ts';
import { checkOllamaReady, createOllamaProvider, importRubricImageWithOllama, listOllamaModels, prewarmOllamaModel, unloadOllamaModel } from './correction/adapters/ai/ollamaProvider.ts';
import { detectOllamaDiagramThinkSetting } from './evaluation/adapters/ai/ollamaThinkingCapabilities.ts';
import { extractBlindVisualGraph } from './evaluation/adapters/ai/blindDiagramGraphClient.ts';
import { extractVisualRelationGraphV2 } from './evaluation/adapters/ai/relationGraphV2Client.ts';
import { eraseTeacherAnnotationColor, prepareLocalFiles, rotateLocalImage } from './correction/adapters/files/localFiles.ts';
import { importRubricFile } from './correction/adapters/files/rubricImport.ts';
import './shared/ui/styles.css';
import './correction/ui/correctionFlow.css';
import './correction/ui/annotationInk.css';
import './shared/ui/modelSelect.css';
import './shared/ui/observability.css';
import './shared/ui/design-system/tokens.css';
import './shared/ui/design-system/controls.css';
import './shared/ui/design-system/application-theme.css';
import './correction/ui/teacherAtelier.css';
import './correction/ui/correctionAtelier.css';
import './correction/ui/atelierBLayout.css';
import './correction/ui/atelierBRubric.css';
import './shared/ui/aiToolsAtelier.css';
import './evaluation/ui/modelEvaluationWorkspace.css';
import './correction/ui/atelierBProcessing.css';

const voiceNotebookWorkbook: import('./correction/ports/voiceNotebookWorkbook.ts').VoiceNotebookWorkbookPort = {
  create: createGradebook,
  async open(bytes, signal) {
    const { openVoiceWorkbook, filterVoiceWorkbookWrites, fillVoiceWorkbook } =
      await import('./correction/adapters/workbook/voiceNotebookXlsx.ts');
    signal.throwIfAborted();
    const book = openVoiceWorkbook(bytes);
    return {
      sheets: book.sheets.map(({ name, rows, lastContentRow }) => ({ name, rows, lastContentRow })),
      check: (sheet, writes) => filterVoiceWorkbookWrites(book.sheets[sheet], writes),
      fill: (sheet, writes) => fillVoiceWorkbook(book, sheet, writes),
    };
  },
  suggest: suggestVoiceWorkbookColumns,
};

const voiceNotebook = { workbook: voiceNotebookWorkbook, ...createVoiceNotebookStorage(window.localStorage), ...createVoiceNotebookTransport(), preferences: createVoiceDictationPreferences(window.localStorage) };
const operationalStorage = operationalConfigurationStorage(window.localStorage);
const laboratory = experimentalLabRepository(publishedExecutionProfileStorage(window.localStorage));
const radarPromotions = radarPromotionStorage(window.localStorage,laboratory);
const publications = publicationCatalogue(radarPromotions,laboratory,window.localStorage);
const workspacePreferencesStorage = { read: readWorkspacePreferences, save: saveWorkspacePreferences };
const localCorrectionRepository = new IndexedDbLocalCorrectionRepository();
const localCorrectionService = createLocalCorrectionService(localCorrectionRepository);
const modelEvaluationService = createModelEvaluationService(new IndexedDbModelEvaluationRepository());
const diagramLabArchive = new IndexedDbDiagramLabArchiveRepository();
const storageDiagnosticsService = createStorageDiagnosticsService(new IndexedDbStorageDiagnosticsRepository());
const scientificDiagramAnalyzer = createOpenAiScientificDiagramAnalyzer();
const scientificDiagramAnalysisService = createScientificDiagramAnalysisService(scientificDiagramAnalyzer);
const correctionLogprobProbe: VisualLogprobProbe = (settings, images, target, context, signal) =>
  probeVisualLogprobs(settings, images, target, context, signal, currentFetch, 'Correction hybride · décision visuelle logprobs');
const backgroundCorrectionService = createBackgroundCorrectionService(new IndexedDbBackgroundCorrectionRepository(), { probeVisualChoice, probeVisualLogprobs: correctionLogprobProbe, checkReady: (settings, signal) => checkOllamaReady(settings, currentFetch, signal), prewarmModel: (settings, model, signal) => prewarmOllamaModel(settings, model, currentFetch, signal), unloadModel: unloadOllamaModel, listModels: (endpoint, signal) => listOllamaModels(endpoint, currentFetch, signal), createProvider: createOllamaProvider, importRubricImage: (images, settings, onProgress, signal) => importRubricImageWithOllama(images, settings, currentFetch, onProgress, signal) }, scientificDiagramAnalysisService);
installLocalMemoryFetchBridge(localCorrectionRepository);
const correctionWorkspaceService = createCorrectionWorkspaceService(
  { readRubricPdfDirectly, probeVisualChoice, probeVisualLogprobs: correctionLogprobProbe, generateCopyAnnotations, prepareQuestionContracts, discoverCompatibleModels: (endpoint, token, signal) => discoverCompatibleModels(endpoint, token, currentFetch, signal), checkReady: (settings, signal) => checkOllamaReady(settings, currentFetch, signal), prewarmModel: (settings, model, signal) => prewarmOllamaModel(settings, model, currentFetch, signal), listModels: (endpoint, signal) => listOllamaModels(endpoint, currentFetch, signal), createProvider: createOllamaProvider, importRubricImage: (images, settings, onProgress, signal) => importRubricImageWithOllama(images, settings, currentFetch, onProgress, signal) },
  {
    exportCopyAnnotationPdf: async (copy) => (await import('./correction/adapters/files/copyAnnotationPdf.ts')).createCopyAnnotationPdf(copy),
    prepareFiles: prepareLocalFiles, rotateImage: rotateLocalImage, eraseTeacherAnnotationColor, importRubric: importRubricFile },
);

const evaluationVision = createEvaluationVisionService({
  detectDiagramThinking: (endpoint, model, requireOff) => detectOllamaDiagramThinkSetting(endpoint, model, currentFetch, requireOff),
  extractBlindDiagramGraph: (endpoint, model, image, signal, onDiagnostic, provider, zoomUncertainArrows) => extractBlindVisualGraph({ endpoint, model, image, signal, onDiagnostic, ...provider, zoomUncertainArrows }),
  extractBlindDiagramGraphV2: (endpoint, model, image, signal, provider) => extractVisualRelationGraphV2({endpoint,model,image,signal,...provider}),
});

const browserOperations: BrowserOperations = {
  network: {
    capture: { isEnabled: isNetworkCaptureEnabled, setEnabled: setNetworkCaptureEnabled },
    clearNetworkHistory, getNetworkInspectorStatus, loadAiWaveHistory, loadNetworkHistory, loadGradingHistory,
    subscribe(listener) {
      window.addEventListener(networkInspectorEvent, listener);
      return () => window.removeEventListener(networkInspectorEvent, listener);
    },
  },
  backup: { createLocalBackup, parseLocalBackup, restoreLocalBackup, summarizeLocalBackup,
    restoreInspectedBackupSettings, inspectLargeBackupInWorker, restoreLargeBackupInWorker,
    migrateOperationalBackupSettings, describeLargeBackupFailure },
  requestPersistentStorage,
};

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserOperationsProvider operations={browserOperations}>
    <RubricAuditProvider auditor={auditRubricWithOllama}>
    <ScientificDiagramDraftProvider repository={{ loadScientificDiagramDraft, saveScientificDiagramDraft, clearScientificDiagramDraft }}>
    <ExperimentTransportsProvider transports={{ sendChat: sendLmStudioDiagramTurn, sendZoom: sendLmStudioZoomDiagramTurn, probeLogprobs: probeVisualLogprobs, readArrowPixels }}>
    <App voiceNotebook={voiceNotebook} experimentalLab={laboratory} publishedExecutionProfiles={publications} radarPromotions={radarPromotions} operationalStorage={operationalStorage} workspacePreferencesStorage={workspacePreferencesStorage} evaluationVision={evaluationVision} service={correctionWorkspaceService} archiveService={localCorrectionService} evaluationService={modelEvaluationService} diagramLabArchive={diagramLabArchive} storageDiagnosticsService={storageDiagnosticsService} backgroundCorrectionService={backgroundCorrectionService} diagramAnalysisService={scientificDiagramAnalysisService} releasePilotModels={unloadPilotOllamaModels} />
    <LocalMemoryCompanion service={localCorrectionService} />
    </ExperimentTransportsProvider>
    </ScientificDiagramDraftProvider>
    </RubricAuditProvider>
    </BrowserOperationsProvider>
  </React.StrictMode>,
);
