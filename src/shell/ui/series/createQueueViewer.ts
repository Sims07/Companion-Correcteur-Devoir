import { accumulateClockwiseRotation } from '../../../correction/domain/scientificPageOrientation.ts';
import type { ImageInput } from '../../../correction/ports/aiProvider.ts';
import type { BackgroundCorrectionJob } from '../../../correction/domain/backgroundCorrection.ts';
import { createQueuedCopyThumbnail } from '../../../correction/ui/queuedCopyThumbnail.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function createQueueViewer({
  copyReview, copyPages, queueWorkspace, workspaceRoute, correctionQueueService, services, teacherModels,
  teacherWorkspace, correctionProgress,
}: Pick<WorkspaceBindings,
  'copyReview' | 'copyPages' | 'queueWorkspace' | 'workspaceRoute' | 'correctionQueueService' | 'services' |
  'teacherModels' | 'teacherWorkspace' | 'correctionProgress'
>) {
  const {
    setFocusedEvidencePage, annotationWrite, setReviewMessage, setCurrentCorrectionId, setStudentLabel,
    setStudentIdentity, setCopyAnnotations, setProposal, setReview, setTeacherQuestions, setIsFinalized,
  } = copyReview;
  const {
    setCopyViewerPage, setQueuedViewer, queuedViewer, setImages, setOriginalImages, setManualRotationAngles,
    setTranscription, setScientificDiagramAnalysis, setPageClassifications,
  } = copyPages;
  const {
    queuedViewerLoadSequence, setQueuedViewerFullJob, selectedSeriesPreviewJob, loadFullQueuedJob,
    selectedSeriesPreviewId, previewLoadSequence, setSelectedSeriesPreviewId, setSelectedSeriesPreviewJob,
    backgroundJobs, isPreparingSeriesCopies, rotatingQueuedPage, setRotatingQueuedPage,
    autoBackgroundCorrection, setBackgroundJobs, loadQueueOverviews, detailsThumbnailsOpen,
    setDetailThumbnails, currentBackgroundJobId, setCurrentBackgroundJobId,
  } = queueWorkspace;
  const { setError } = workspaceRoute;
  const { backgroundService } = correctionQueueService;
  const { service } = services;
  const { teacherRunSettings } = teacherModels;
  const { activeAssignmentId, setCopyOverviewNotice, setPendingRemoval } = teacherWorkspace;
  const { setTeacherAnnotations } = correctionProgress;

  function showEvidencePage(pageNumber: number) {
    setFocusedEvidencePage(pageNumber);
    const page = document.getElementById('review-copy-page-' + pageNumber);
    const pane = page?.closest<HTMLElement>('.review-source-pane');
    if (!page || !pane || getComputedStyle(pane).position !== 'sticky') {
      setCopyViewerPage(pageNumber - 1);
      return;
    }
    pane.scrollTop += page.getBoundingClientRect().top - pane.getBoundingClientRect().top - pane.clientTop;
  }

  async function openQueuedCopyViewer(jobId: string, pageIndex: number) {
    const version = ++queuedViewerLoadSequence.current;
    setQueuedViewer({ jobId, pageIndex });
    setQueuedViewerFullJob(null);
    if (selectedSeriesPreviewJob?.id === jobId) {
      setQueuedViewerFullJob(selectedSeriesPreviewJob);
      return;
    }
    try {
      const full = await loadFullQueuedJob(jobId);
      if (version !== queuedViewerLoadSequence.current) return;
      if (full) setQueuedViewerFullJob(full);
      else {
        setQueuedViewer(null);
        setError('Cette page est introuvable dans la file locale.');
      }
    } catch {
      if (version !== queuedViewerLoadSequence.current) return;
      setQueuedViewer(null);
      setError('Impossible de charger les pages de cette copie.');
    }
  }

  function closeQueuedCopyViewer() {
    queuedViewerLoadSequence.current += 1;
    setQueuedViewer(null);
    setQueuedViewerFullJob(null);
  }

  async function toggleSeriesPreview(jobId: string) {
    const opening = selectedSeriesPreviewId !== jobId;
    const version = ++previewLoadSequence.current;
    setSelectedSeriesPreviewId(opening ? jobId : null);
    setSelectedSeriesPreviewJob(null);
    if (!opening) { closeQueuedCopyViewer(); return; }
    try {
      const full = await loadFullQueuedJob(jobId);
      if (previewLoadSequence.current !== version) return;
      if (full) setSelectedSeriesPreviewJob(full);
      else setError('Cette copie n’est plus disponible dans la file.');
    } catch {
      if (previewLoadSequence.current === version) setError('Impossible de charger les pages de cette copie.');
    }
  }

  async function rotateQueuedCopyPage(job: BackgroundCorrectionJob, pageIndex: number, clockwiseDegrees: 90 | 270) {
    const currentStatus = backgroundJobs.find((entry) => entry.id === job.id)?.status ?? job.status;
    if (currentStatus === 'completed' || isPreparingSeriesCopies || rotatingQueuedPage !== null) return false;
    const rotationKey = `${job.id}:${pageIndex}`;
    let pausedForRotation = false;
    setRotatingQueuedPage(rotationKey);
    try {
      await annotationWrite.current;
      const source = job.imagesDeferred ? await loadFullQueuedJob(job.id) : job;
      if (!source) throw new Error('Cette copie n’est plus disponible sur cet appareil.');
      const original = source.originalImages[pageIndex] ?? source.images[pageIndex];
      if (!original) throw new Error('La page à tourner est introuvable.');
      // A batch can start immediately. Pause at the next safe model boundary so the
      // teacher can still correct orientation without racing an in-flight image read.
      if (currentStatus === 'processing') {
        await backgroundService.pauseAndWait();
        pausedForRotation = true;
      }
      const nextAngle = accumulateClockwiseRotation(source.rotationAngles?.[pageIndex] ?? 0, clockwiseDegrees);
      const rotated = nextAngle === 0 ? original : await service.rotateImage(original, nextAngle);
      const nextImages = source.images.map((image, index) => index === pageIndex ? rotated : image);
      const nextAngles = { ...(source.rotationAngles ?? {}), [pageIndex]: nextAngle };
      await backgroundService.updateImages(job.id, nextImages, nextAngles, {
        ...teacherRunSettings, autoBackgroundCorrection,
      });
      setReviewMessage(`Orientation de la page ${pageIndex + 1} de « ${job.label} » modifiée. La transcription et les évaluations précédentes ont été invalidées ; la copie sera relue avec l’image corrigée.`);
      setBackgroundJobs(await loadQueueOverviews(activeAssignmentId));
      const updated = await loadFullQueuedJob(job.id);
      if (selectedSeriesPreviewId === job.id) setSelectedSeriesPreviewJob(updated);
      if (queuedViewer?.jobId === job.id) setQueuedViewerFullJob(updated);
      if (detailsThumbnailsOpen && updated) {
        const thumbnails: Array<ImageInput | null> = [];
        for (const page of updated.images) thumbnails.push(await createQueuedCopyThumbnail(page));
        setDetailThumbnails((current) => ({ ...current, [job.id]: thumbnails }));
      }
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'La rotation de cette page a échoué.');
      return false;
    } finally {
      if (pausedForRotation) backgroundService.resume(activeAssignmentId);
      setRotatingQueuedPage(null);
    }
  }

  async function removeSeriesCopy(job: BackgroundCorrectionJob) {
    if (job.status === 'processing' || job.status === 'completed') return;
    try {
      await backgroundService.remove(job.id);
      const remainingJobs = await loadQueueOverviews(activeAssignmentId);
      setBackgroundJobs(remainingJobs);
      if (selectedSeriesPreviewId === job.id) setSelectedSeriesPreviewJob(null);
      if (selectedSeriesPreviewId === job.id) setSelectedSeriesPreviewId(null);
      if (currentBackgroundJobId === job.id) {
        // A copy opened before returning to the overview must not remain as a ghost draft.
        setCurrentBackgroundJobId(null);
        setCurrentCorrectionId(null);
        setStudentLabel('');
        setStudentIdentity(null);
        setCopyAnnotations([]);
        setImages([]);
        setOriginalImages([]);
        setManualRotationAngles({});
        setTranscription(null);
        setScientificDiagramAnalysis(null);
        setPageClassifications(null);
        setProposal(null);
        setReview([]);
        setTeacherQuestions('');
        setTeacherAnnotations('');
        setIsFinalized(false);
      }
      setReviewMessage(`La copie « ${job.label} » a été retirée du devoir.`);
      setCopyOverviewNotice(`La copie « ${job.label} » a été retirée du devoir.`);
      setError('');
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Impossible de retirer cette copie.';
      setCopyOverviewNotice('');
      setError(message);
    }
  }

  function requestRemoveSeriesCopy(job: BackgroundCorrectionJob) {
    if (job.status !== 'processing' && job.status !== 'completed') setPendingRemoval({ kind: 'copy', job });
  }

  return {
    rotateQueuedCopyPage, requestRemoveSeriesCopy, openQueuedCopyViewer, toggleSeriesPreview, showEvidencePage,
    closeQueuedCopyViewer, removeSeriesCopy,
  };
}
