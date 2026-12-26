import { createBackgroundCorrection, type BackgroundCorrectionJob } from '../../../correction/domain/backgroundCorrection.ts';
import { streamBatchCopies } from '../../../correction/application/prepareBatchCopies.ts';
import { autoRotateScientificPages } from '../../../correction/application/autoRotateScientificPages.ts';
import { buildAssignmentContext } from '../../../correction/domain/assignmentContext.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function createSeriesIntake({
  teacherWorkspace, teacherModels, correctionProgress, queueWorkspace, correctionOverview, workspaceRoute,
  copyPages, services, rubricImportState, correctionQueueService, copyReview,
}: Pick<WorkspaceBindings,
  'teacherWorkspace' | 'teacherModels' | 'correctionProgress' | 'queueWorkspace' | 'correctionOverview' |
  'workspaceRoute' | 'copyPages' | 'services' | 'rubricImportState' | 'correctionQueueService' | 'copyReview'
>) {
  const {
    isScientificDiagramAssignment, setCopyOverviewNotice, activeAssignmentId, assignmentTitle,
    assignmentDescription, educationLevel, rubric, setShowCopyIntake, setCopyOverviewFilter,
    setCopyOverviewFilterTouched,
  } = teacherWorkspace;
  const {
    teacherDiagramSettings, teacherSettings, teacherExecution, teacherConfigurationIssue, teacherRunSettings,
  } = teacherModels;
  const { isAnalyzing } = correctionProgress;
  const {
    isPreparingSeriesCopies, setIsPreparingSeriesCopies, seriesGroupingMode, backgroundJobs,
    backgroundCopyLabel, backgroundCopyDetectTeacherAnnotations, autoBackgroundCorrection, intakeAssignment,
    setBackgroundCopyLabel, setSeriesPickerVersion, setBackgroundCopyDetectTeacherAnnotations,
    loadQueueOverviews, setBackgroundJobs, setDetailsThumbnailsOpen,
  } = queueWorkspace;
  const {
    diagramIssue, teacherRubricReady, hasUntitledTeacherCriteria, validation, fromNotebook, writtenRubric,
  } = correctionOverview;
  const { setError } = workspaceRoute;
  const {
    correctionMode, subjectImages, subjectTranscription, autoRotateScientificDiagrams, setSubjectImages,
    setSubjectTranscription,
  } = copyPages;
  const { service, diagramAnalysisService } = services;
  const { question } = rubricImportState;
  const { backgroundService } = correctionQueueService;
  const { setReviewMessage } = copyReview;

  function enqueueBackgroundCopy(files: FileList | readonly File[] | null, start?: boolean, subjectFiles?: File[]): Promise<boolean> {
    return enqueueCopyFiles(files, start, subjectFiles);
  }

  function enqueuePhoneBatch(files: readonly File[], subjectFiles?: File[]): Promise<boolean> {
    return enqueueCopyFiles(files, false, subjectFiles, 'each-file');
  }

  async function enqueueCopyFiles(files: FileList | readonly File[] | null, start?: boolean, subjectFiles?: File[], groupingOverride?: 'each-file' | 'group-files'): Promise<boolean> {
    const activeSettings = isScientificDiagramAssignment ? teacherDiagramSettings : teacherSettings;
    const { endpoint, apiCompatible, apiKey, visionModel = '', analysisModel = '', thinking: analysisThinking = false,
      correctionMethod = 'generative' } = activeSettings;
    if (!files?.length || isAnalyzing || isPreparingSeriesCopies) return false;
    if (diagramIssue && start !== false) { setError(diagramIssue); return false; }
    if (!teacherRubricReady) { setError(hasUntitledTeacherCriteria ? 'Donnez un intitulé à chaque critère.' : validation.errors.join(' ')); return false; }
    const separateSubject = !isScientificDiagramAssignment && correctionMode === 'separate';
    if (separateSubject && !subjectFiles?.length && !subjectImages.length && !subjectTranscription) { setError('Importez le sujet de référence avant d’ajouter des copies.'); return false; }
    if (start === true && !teacherExecution) { setError(teacherConfigurationIssue || 'Choisissez un modèle principal avant de corriger.'); return false; }
    setIsPreparingSeriesCopies(true);
    setCopyOverviewNotice('');
    setError('');
    try {
      // Prepare the common subject once. Never mix those pages into the student file groups.
      const replacement = separateSubject && subjectFiles?.length ? await service.prepareFiles(subjectFiles) : undefined;
      if (replacement && !replacement.length) throw new Error('Le sujet ne contient aucune page lisible. Choisissez un autre fichier.');
      const reference = replacement ?? (separateSubject || isScientificDiagramAssignment ? subjectImages : []);
      const referenceText = !replacement && (separateSubject || isScientificDiagramAssignment) ? subjectTranscription : null;
      const selectedFiles = Array.from(files);
      const effectiveGrouping = groupingOverride ?? seriesGroupingMode;
      const fileGroups = effectiveGrouping === 'group-files' ? [selectedFiles] : selectedFiles.map((file) => [file]);
      const now = new Date().toISOString();
      const firstCopyNumber = backgroundJobs.length + 1;
      const jobs = streamBatchCopies(
        fileGroups,
        (selected) => service.prepareFiles(selected),
        (group, prepared, index) => {
          const label = backgroundCopyLabel.trim() && (!groupingOverride && (effectiveGrouping === 'group-files' || group.length === 1 && selectedFiles.length === 1))
            ? backgroundCopyLabel.trim()
            : effectiveGrouping === 'group-files'
              ? `Copie ${firstCopyNumber + index}`
              : group[0].name || `Copie ${firstCopyNumber + index}`;
          return createBackgroundCorrection({
            id: `queued-copy-${crypto.randomUUID()}`,
            assignmentId: activeAssignmentId,
            label,
            ...(start === false ? { holdForTeacher: true } : {}),
            question: buildAssignmentContext({ title: assignmentTitle, description: assignmentDescription, educationLevel, question }),
            rubric: structuredClone(fromNotebook ? writtenRubric : rubric),
            ...(fromNotebook ? { notebookTextOnly: true } : {}),
            correctionMode,
            ...(isScientificDiagramAssignment ? { gradingFlow: 'scientific-diagram-direct' as const } : {}),
            images: prepared,
            originalImages: prepared,
            subjectImages: reference,
            ...(referenceText ? { subjectTranscription: referenceText } : {}),
            detectTeacherAnnotations: isScientificDiagramAssignment ? false : backgroundCopyDetectTeacherAnnotations,
            annotationInkColor: 'none',
            annotationInkColorApplied: true,
            visionModel,
            analysisModel,
            thinking: analysisThinking,
            correctionMethod,
            createdAt: now,
            updatedAt: now,
          });
        },
      );
      let importedCount = 0;
      let hasMultiPageCopy = false;
      let automaticRotationCount = 0;
      let automaticRotationUnavailable = false;
      async function* prepareJobs() {
        for await (let job of jobs) {
          if (start !== false && autoRotateScientificDiagrams && !isScientificDiagramAssignment) {
            try {
              const rotation = await autoRotateScientificPages(
                job.images,
                (pages) => diagramAnalysisService.classifyPages({ images: pages, model: visionModel, endpoint, apiKey: apiKey ?? '', apiCompatible }),
                (image, degrees) => service.rotateImage(image, degrees),
              );
              automaticRotationCount += rotation.rotatedPages.length;
              job = { ...job, images: rotation.images, originalImages: job.images, rotationAngles: Object.fromEntries(rotation.rotatedPages.map(({ pageIndex, degrees }) => [pageIndex, degrees])) as Record<number, 0 | 90 | 180 | 270>, scientificPageClassifications: rotation.classifications };
            } catch { automaticRotationUnavailable = true; }
          }
          importedCount += 1;
          hasMultiPageCopy ||= job.images.length > 1;
          yield job;
        }
      }
      const settings = { ...teacherRunSettings, autoBackgroundCorrection: start ?? autoBackgroundCorrection };
      if (backgroundService.enqueueBatch) await backgroundService.enqueueBatch(prepareJobs(), settings);
      else {
        // Compatibility with injected services without streaming capabilities.
        const prepared: BackgroundCorrectionJob[] = [];
        for await (const job of prepareJobs()) prepared.push(job);
        for (const job of prepared) await backgroundService.enqueue(job, settings);
      }
      if (intakeAssignment.current !== activeAssignmentId) return true;
      if (replacement) {
        setSubjectImages(replacement);
        setSubjectTranscription(null);
      }
      setBackgroundCopyLabel('');
      setSeriesPickerVersion((version) => version + 1);
      setBackgroundCopyDetectTeacherAnnotations(false);
      const updatedJobs = await loadQueueOverviews(activeAssignmentId);
      if (intakeAssignment.current !== activeAssignmentId) return true;
      setBackgroundJobs(updatedJobs);
      const rotationMessage = automaticRotationUnavailable
        ? ' La détection d’orientation a échoué pour certaines copies : leurs images originales sont conservées sans rotation.'
        : automaticRotationCount > 0
          ? ` ${automaticRotationCount} page(s) de schéma tournée(s) automatiquement après vérification.`
          : start !== false && autoRotateScientificDiagrams ? ' Aucune rotation fiable nécessaire.' : '';
      const notice = (start ?? autoBackgroundCorrection
        ? `${importedCount} copie(s) ajoutée(s). Les corrections démarrent automatiquement, l’une après l’autre.`
        : `${importedCount} copie(s) ajoutée(s). Vérifiez la liste ci-dessous, puis démarrez les corrections lorsque vous êtes prêt.`) + rotationMessage;
      setReviewMessage(notice);
      if (start !== undefined) {
        setCopyOverviewNotice(notice);
        setShowCopyIntake(false);
        setCopyOverviewFilter('all');
        setCopyOverviewFilterTouched(true);
        if (!start && hasMultiPageCopy) setDetailsThumbnailsOpen(true);
      }
      return true;
    } catch (cause) {
      if (intakeAssignment.current === activeAssignmentId) setError(cause instanceof Error ? cause.message : 'Impossible d’ajouter ces copies à la liste des copies à corriger.');
      return false;
    } finally {
      setIsPreparingSeriesCopies(false);
    }
  }

  return {
    enqueueBackgroundCopy,
    enqueuePhoneBatch,
  };
}
