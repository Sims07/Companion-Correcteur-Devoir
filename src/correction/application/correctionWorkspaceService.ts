import type { GradingModelSettings } from '../ports/aiProvider.ts';
import type { LocalFileGateway, GradingModelGateway, RubricImportProgress } from '../ports/correctionWorkspace.ts';

/** Application-facing API consumed by the correction screen. */
export interface CorrectionWorkspaceService extends GradingModelGateway, LocalFileGateway {}

/**
 * Application boundary for correction workspace use cases.
 * Concrete browser, PDF and HTTP implementations are injected at startup.
 */
export function createCorrectionWorkspaceService(
  gateway: GradingModelGateway,
  files: LocalFileGateway,
): CorrectionWorkspaceService {
  return {
    ...(gateway.probeVisualChoice ? { probeVisualChoice: gateway.probeVisualChoice.bind(gateway) } : {}),
    ...(gateway.probeVisualLogprobs ? { probeVisualLogprobs: gateway.probeVisualLogprobs.bind(gateway) } : {}),
    ...(gateway.generateCopyAnnotations ? { generateCopyAnnotations: gateway.generateCopyAnnotations.bind(gateway) } : {}),
    ...(files.exportCopyAnnotationPdf ? { exportCopyAnnotationPdf: files.exportCopyAnnotationPdf.bind(files) } : {}),
    ...(gateway.prepareQuestionContracts ? { prepareQuestionContracts: gateway.prepareQuestionContracts.bind(gateway) } : {}),
    checkReady: (settings: GradingModelSettings, signal?: AbortSignal) => gateway.checkReady(settings, signal),
    ...(gateway.discoverCompatibleModels ? { discoverCompatibleModels: gateway.discoverCompatibleModels.bind(gateway) } : {}),
    createProvider: (settings) => gateway.createProvider(settings),
    ...(gateway.readRubricPdfDirectly ? { readRubricPdfDirectly: gateway.readRubricPdfDirectly.bind(gateway) } : {}),
    importRubricImage: (images, settings, onProgress?: (progress: RubricImportProgress) => void, signal?: AbortSignal) => gateway.importRubricImage(images, settings, onProgress, signal),
    prepareFiles: (selected) => files.prepareFiles(selected),
    rotateImage: (image, degrees) => files.rotateImage(image, degrees),
    eraseTeacherAnnotationColor: (image, color) => files.eraseTeacherAnnotationColor(image, color),
    importRubric: (file) => files.importRubric(file),
  };
}
