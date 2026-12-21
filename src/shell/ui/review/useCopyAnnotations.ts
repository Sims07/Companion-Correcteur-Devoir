import { useRef } from 'react';
import { appendNewCopyAnnotations } from '../../../correction/domain/copyAnnotationSuggestions.ts';
import { prepareCopyAnnotationLabFixture } from '../../../correction/ui/components/CopyAnnotationLab.tsx';
import type { CopyAnnotationEdit } from '../../../correction/ui/components/CopyAnnotationPanel.tsx';
import { copyAnnotationMessage, MAX_COPY_ANNOTATION_LENGTH, type CopyAnnotation, type CopyAnnotationPlacement } from '../../../correction/domain/copyAnnotationFeature.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function useCopyAnnotations({
  copyReview, workspaceRoute, queueWorkspace, correctionQueueService, services, teacherWorkspace, copyPages,
}: Pick<WorkspaceBindings,
  'copyReview' | 'workspaceRoute' | 'queueWorkspace' | 'correctionQueueService' | 'services' | 'teacherWorkspace' |
  'copyPages'
>) {
  const {
    copyAnnotations, setCopyAnnotations, isFinalized, currentCorrectionId, annotationWriteStatus,
    annotationWrite, review, teacherQuestions, archivedCorrections, setArchivedCorrections,
    annotationGeneration, teacherAnnotationModelSettings, setCopyAnnotationListOpen, annotationLab,
    annotationModelSettings, setAnnotationLabResult, setCopyAnnotationEdit, copyAnnotationEdit,
  } = copyReview;
  const { interfaceMode, setError } = workspaceRoute;
  const { currentBackgroundJobId } = queueWorkspace;
  const { backgroundService } = correctionQueueService;
  const { archiveService, service } = services;
  const { rubric } = teacherWorkspace;
  const { images } = copyPages;

  const latestAnnotationContext = useRef({ copyAnnotations, persistCopyAnnotations });
  if (interfaceMode === 'teacher') {
    latestAnnotationContext.current = { copyAnnotations, persistCopyAnnotations };
  }

  function persistCopyAnnotations(next: CopyAnnotation[]) {
    latestAnnotationContext.current.copyAnnotations = next;
    setCopyAnnotations(next);
    const jobId = isFinalized ? null : currentBackgroundJobId;
    const correctionId = isFinalized ? currentCorrectionId : null;
    const savedCopyId = jobId ?? correctionId;
    if (!savedCopyId) return;
    const write = { failed: false };
    annotationWriteStatus.current.set(savedCopyId, write);
    annotationWrite.current = annotationWrite.current.then(async () => {
      if (jobId) {
        await backgroundService.saveReviewDraft(jobId, review, teacherQuestions, next);
      } else if (correctionId) {
        const archived = await archiveService.getCorrection?.(correctionId)
          ?? archivedCorrections.find((correction) => correction.id === correctionId);
        if (!archived?.snapshot) throw new Error('La correction locale est introuvable.');
        const updated = { ...archived, updatedAt: new Date().toISOString(), snapshot: { ...archived.snapshot, copyAnnotations: next } };
        await archiveService.saveCorrection(updated);
        setArchivedCorrections((records) => records.map((record) => record.id === correctionId && !record.imagesDeferred ? updated : record));
      }
      if (annotationWriteStatus.current.get(savedCopyId) === write) annotationWriteStatus.current.delete(savedCopyId);
    }).catch((cause) => {
      write.failed = true;
      setError(cause instanceof Error ? `Impossible de sauvegarder les annotations : ${cause.message}` : 'Impossible de sauvegarder les annotations.');
    });
  }

  function startCopyAnnotationGeneration() {
    const generateCopyAnnotations = service.generateCopyAnnotations;
    if (!generateCopyAnnotations) return;
    const criteria = review.flatMap((item) => {
      const criterion = rubric.criteria.find((entry) => entry.id === item.criterionId);
      if (!criterion || item.assessmentStatus === 'not-evaluated') return [];
      return [{
        criterionId: item.criterionId, title: criterion.title, points: item.teacherPoints,
        maxPoints: criterion.maxPoints, evidence: item.evidence, rationale: item.rationale,
        remark: copyAnnotationMessage(item), pageNumber: item.pageNumber, subcriteria: item.subcriteria,
      }];
    });
    void annotationGeneration.start(
      (signal, onPhase) => generateCopyAnnotations(images, criteria, teacherAnnotationModelSettings, signal, onPhase),
      (suggestions) => {
        const latest = latestAnnotationContext.current;
        const next = appendNewCopyAnnotations(latest.copyAnnotations, suggestions);
        const added = next.length - latest.copyAnnotations.length;
        if (added) { latest.persistCopyAnnotations(next); setCopyAnnotationListOpen(true); }
        return added;
      },
    );
  }

  function startCopyAnnotationLab() {
    const generateCopyAnnotations = service.generateCopyAnnotations;
    if (!generateCopyAnnotations) return;
    let preview = '';
    void annotationLab.start((signal, onPhase) => {
      const fixture = prepareCopyAnnotationLabFixture();
      preview = fixture.preview;
      return generateCopyAnnotations(fixture.images, fixture.criteria, annotationModelSettings, signal, onPhase);
    }, (annotations) => {
      setAnnotationLabResult({ preview, annotations });
      return annotations.length;
    });
  }

  function saveCopyAnnotation(annotation: CopyAnnotation) {
    const message = annotation.message.trim();
    if (!message) return;
    const next = { ...annotation, message: message.slice(0, MAX_COPY_ANNOTATION_LENGTH) };
    persistCopyAnnotations(copyAnnotations.some((entry) => entry.id === next.id)
      ? copyAnnotations.map((entry) => entry.id === next.id ? next : entry)
      : [...copyAnnotations, next]);
    setCopyAnnotationEdit(null);
  }

  function selectCopyAnnotation(edit: CopyAnnotationEdit, page?: number) {
    setCopyAnnotationEdit(edit);
    if (edit.selecting) {
      requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(
        `#review-copy-page-${page ?? 1} .copy-annotation-placement-target`,
      )?.focus());
    }
  }

  function placeCopyAnnotation(placement: CopyAnnotationPlacement) {
    if (!copyAnnotationEdit?.selecting) return;
    const annotation = { ...copyAnnotationEdit.annotation, placement };
    if (copyAnnotationEdit.saveOnPlacement) saveCopyAnnotation(annotation);
    else setCopyAnnotationEdit({ annotation, selecting: false, saveOnPlacement: false });
  }

  return {
    persistCopyAnnotations, startCopyAnnotationLab, selectCopyAnnotation, saveCopyAnnotation,
    startCopyAnnotationGeneration, placeCopyAnnotation,
  };
}
