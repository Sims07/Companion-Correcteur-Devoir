import { PhoneImportChoices } from '../scan/PhoneImportChoices.tsx';
import { useScanBatchState } from '../scan/PhoneCopyImport.tsx';
import { isScanBusy } from '../scan/scanBatchTask.ts';
import { NotebookCopyFrame } from '../../../correction/ui/NotebookTabs.tsx';
import { locationOf } from '../../../correction/domain/gradebook.ts';
import { backgroundCorrectionStatusLabel } from '../../../correction/domain/backgroundCorrection.ts';
import { planBatchRegrading } from '../../../correction/application/regradingJob.ts';
import { CorrectionOverview } from '../../../correction/ui/CorrectionOverview.tsx';
import { TeacherCopyIntake } from '../../../correction/ui/components/TeacherCopyIntake.tsx';
import { Button, Dialog, Field, StatusNotice, TextArea } from '../../../shared/ui/design-system/index.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function AssignmentOverview({
  workspaceRoute, teacherWorkspace, notebookControls, queueWorkspace, correctionProgress, notebookReview,
  copyRelease, correctionOverview, copyReview, regrading, copyPages, copyNavigator, operationStop,
  seriesRetries, queueViewer, archiveEditor, reviewReadiness, seriesIntake, teacherModels,
}: Pick<WorkspaceBindings,
  'workspaceRoute' | 'teacherWorkspace' | 'notebookControls' | 'queueWorkspace' | 'correctionProgress' |
  'notebookReview' | 'copyRelease' | 'correctionOverview' | 'copyReview' | 'regrading' | 'copyPages' |
  'copyNavigator' | 'operationStop' | 'seriesRetries' | 'queueViewer' | 'archiveEditor' | 'reviewReadiness' |
  'seriesIntake' | 'teacherModels'
>) {
  const scanBatch = useScanBatchState();
  const { interfaceMode } = workspaceRoute;
  const {
    teacherStep, assessmentDate, classLabel, educationLevel, assessmentType, assignmentTitle,
    setNotebookSession, setShowCopyIntake, setShowAssignmentsHome, setStartWithResults, setTeacherStep,
    setShowAiSettings, rubric, activeAssignmentId, copyOverviewNotice, copyOverviewFilter, copyOverviewQuery,
    setCopyOverviewQuery, setCopyOverviewFilterTouched, setCopyOverviewFilter, showCopyIntake,
    isScientificDiagramAssignment,
  } = teacherWorkspace;
  const { notebookOverview, notebookActions } = notebookControls;
  const {
    isPreparingSeriesCopies, allBackgroundJobs, isStartingSeriesCorrections, currentBackgroundJobId,
    loadFullQueuedJob, seriesGroupingMode, setSeriesGroupingMode, backgroundCopyLabel, setBackgroundCopyLabel,
    backgroundCopyDetectTeacherAnnotations, setBackgroundCopyDetectTeacherAnnotations, backgroundJobs,
    detailsThumbnailsOpen, setDetailsThumbnailsOpen, detailThumbnails, rotatingQueuedPage,
  } = queueWorkspace;
  const { isAnalyzing, isStoppingOperation } = correctionProgress;
  const { returnToNotebook } = notebookReview;
  const { restoreCurrentAssignmentSettings } = copyRelease;
  const {
    writtenRubric, reviewedTotal, validation, diagramIssue, fromNotebook, teacherRubricReady,
  } = correctionOverview;
  const {
    archivedCorrectionsForActiveAssignment, isFinalized, studentLabel, proposal, regradingCorrectionId,
    assignmentInstructionDraft, setAssignmentInstructionDraft,
  } = copyReview;
  const { openAssignmentInstruction, regradeArchivedCorrection, applyAssignmentInstruction } = regrading;
  const { images, correctionMode, setCorrectionMode, subjectImages } = copyPages;
  const { startNextCopy, loadNextQueuedCopy } = copyNavigator;
  const { stopCurrentOperations } = operationStop;
  const { startSeriesCorrections, retryQueuedCorrection } = seriesRetries;
  const { requestRemoveSeriesCopy, openQueuedCopyViewer, rotateQueuedCopyPage } = queueViewer;
  const { openArchivedCorrection } = archiveEditor;
  const { subjectReady } = reviewReadiness;
  const { enqueueBackgroundCopy, enqueuePhoneBatch } = seriesIntake;
  const { teacherExecution } = teacherModels;

  return <>
      {interfaceMode === 'teacher' && teacherStep === 'overview' &&
      <NotebookCopyFrame active={notebookOverview}
        context={notebookOverview ? locationOf({ assessmentDate, classLabel, educationLevel, assessmentType }) : undefined}
        actions={notebookActions} title={assignmentTitle} busy={isPreparingSeriesCopies || isAnalyzing}
        onReturn={() => { setNotebookSession(undefined); setShowCopyIntake(false); setShowAssignmentsHome(true); }}
        onEntry={() => returnToNotebook()}
        onStats={() => { returnToNotebook(); setStartWithResults(true); }}
        onRubric={() => { restoreCurrentAssignmentSettings(); setShowCopyIntake(false); setTeacherStep('rubric'); }}
        onSettings={() => setShowAiSettings(true)}>
      {scanBatch.assignmentId === activeAssignmentId && !showCopyIntake && scanBatch.message && <StatusNotice tone={scanBatch.phase === 'failed' ? 'error' : scanBatch.phase === 'success' ? 'success' : 'info'}>{scanBatch.message}{isScanBusy(scanBatch) && <Button variant="quiet" onClick={() => setShowCopyIntake(true)}>Voir le transfert</Button>}</StatusNotice>}
      {notebookOverview && writtenRubric.criteria.length < rubric.criteria.length && <StatusNotice tone="info">
        Seules les réponses écrites sont proposées par l’IA. Complétez les schémas dans le carnet.
      </StatusNotice>}
      <CorrectionOverview
        jobs={allBackgroundJobs.filter((job) => job.assignmentId === activeAssignmentId)}
        notice={copyOverviewNotice}
        corrections={archivedCorrectionsForActiveAssignment}
        assignmentActions={<Button variant="secondary" disabled={isStartingSeriesCorrections || isAnalyzing}
          onClick={openAssignmentInstruction}>Consigne du devoir</Button>}
        filter={copyOverviewFilter}
        query={copyOverviewQuery} onQueryChange={setCopyOverviewQuery}
        onFilterChange={(filter) => { setCopyOverviewFilterTouched(true); setCopyOverviewFilter(filter); }}
        currentCopy={images.length > 0 && !isFinalized && !currentBackgroundJobId ? { label: studentLabel || images[0]?.fileName || 'Copie en cours', pageCount: images.length, status: isAnalyzing ? 'processing' : proposal ? 'to-review' : 'to-do', score: proposal ? reviewedTotal : null, maximumPoints: validation.maximumPoints, updatedAt: '9999-12-31T23:59:59.999Z' } : null}
        onAddCopy={() => {
          if (showCopyIntake) { setShowCopyIntake(false); return; }
          void (async () => {
            if (images.length && !isFinalized && !currentBackgroundJobId) {
              const saved = await startNextCopy({ forceNew: true, stayInOverview: true });
              if (!saved) return;
            }
            setShowCopyIntake(true);
          })();
        }}
        addCopyExpanded={showCopyIntake}
        pendingCount={allBackgroundJobs.filter((job) => job.assignmentId === activeAssignmentId && job.status === 'pending').length}
        isStartingCorrections={isStartingSeriesCorrections}
        isStoppingCorrections={isStoppingOperation}
        onStopCorrections={() => { void stopCurrentOperations(); }}
        onStartCorrections={() => { void startSeriesCorrections(); }}
        onOpenJob={(jobId) => { void loadNextQueuedCopy(jobId); }}
        onRemoveJob={(jobId) => { void (async () => { const job = await loadFullQueuedJob(jobId); if (job?.assignmentId === activeAssignmentId) requestRemoveSeriesCopy(job); })(); }}
        onRetryJob={(jobId) => { void retryQueuedCorrection(jobId); }}
        onReviewNextCopy={() => {
          if (images.length > 0 && !currentBackgroundJobId && proposal) {
            setTeacherStep('review');
            return;
          }
          const next = allBackgroundJobs
            .filter((job) => job.assignmentId === activeAssignmentId && ['ready', 'needs-review', 'reviewing'].includes(job.status))
            .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0];
          if (next) void loadNextQueuedCopy(next.id);
          else if (images.length > 0 && !currentBackgroundJobId) setTeacherStep(proposal ? 'review' : 'copy');
        }}
        onOpenCorrection={(correction) => { openArchivedCorrection(correction); }}
        onRegradeCorrection={(correction) => { void regradeArchivedCorrection(correction); }}
        regradingCorrectionId={regradingCorrectionId}
        onOpenCurrentCopy={() => { setShowAiSettings(false); setTeacherStep(proposal ? 'review' : 'copy'); }}
      >
        {assignmentInstructionDraft?.assignmentId === activeAssignmentId && (() => {
          const plan = planBatchRegrading(activeAssignmentId, archivedCorrectionsForActiveAssignment, allBackgroundJobs);
          return <Dialog title="Consigne du devoir" onClose={() => setAssignmentInstructionDraft(undefined)} size="wide"
            actions={<>
              <Button variant="quiet" onClick={() => setAssignmentInstructionDraft(undefined)}>Annuler</Button>
              <Button variant={plan.count ? 'secondary' : 'primary'} onClick={() => { void applyAssignmentInstruction(false); }}>Enregistrer la consigne</Button>
              {plan.count > 0 && <Button variant="primary" disabled={plan.busy || isAnalyzing || isPreparingSeriesCopies || Boolean(regradingCorrectionId)}
                onClick={() => { void applyAssignmentInstruction(true); }}>Enregistrer et recorriger ({plan.count})</Button>}
            </>}>
            <Field label="Consigne de correction" htmlFor="assignment-batch-instruction">
              <TextArea id="assignment-batch-instruction" rows={6} value={assignmentInstructionDraft.value}
                onChange={event => {
                  const value = event.currentTarget.value;
                  setAssignmentInstructionDraft(current => current ? { ...current, value, error: undefined } : current);
                }} />
            </Field>
            {plan.count > 0 && <p>Les copies déjà importées, même validées, seront recorrigées sans nouvel import. Les nouvelles propositions remplaceront les notes précédentes après validation.</p>}
            {plan.busy && <p role="status">Attendez la fin de la correction en cours ou arrêtez-la pour relancer ce lot.</p>}
            {assignmentInstructionDraft.error && <p className="validation" role="alert">{assignmentInstructionDraft.error}</p>}
          </Dialog>;
        })()}
        {showCopyIntake && <TeacherCopyIntake
        grouping={seriesGroupingMode}
        onGroupingChange={setSeriesGroupingMode}
        studentLabel={backgroundCopyLabel}
        onStudentLabelChange={setBackgroundCopyLabel}
        hasTeacherAnnotations={backgroundCopyDetectTeacherAnnotations}
        onTeacherAnnotationsChange={setBackgroundCopyDetectTeacherAnnotations}
        key={activeAssignmentId}
        subject={isScientificDiagramAssignment ? undefined : {
          mode: correctionMode, onChange: setCorrectionMode, ready: subjectReady && correctionMode === 'separate',
          label: subjectImages[0]?.fileName, pages: subjectImages,
        }}
        onImport={enqueueBackgroundCopy}
        phoneBusy={scanBatch.assignmentId === activeAssignmentId && isScanBusy(scanBatch)}
        renderPhoneImport={(disabled, referenceFiles) => <PhoneImportChoices assignmentId={activeAssignmentId} title={assignmentTitle}
          disabled={disabled} onImport={files => enqueuePhoneBatch(files, referenceFiles)} />}
        canStart={Boolean(teacherExecution) && !diagramIssue}
        onClose={() => setShowCopyIntake(false)}
        onOpenDetailedCopy={fromNotebook ? undefined : () => { setShowCopyIntake(false); void startNextCopy({ forceNew: true }); }}
        busy={isPreparingSeriesCopies || isAnalyzing}
        rubricReady={teacherRubricReady}
        />}
      </CorrectionOverview>

      {interfaceMode === 'teacher' && teacherStep === 'overview' && backgroundJobs.some((job) => job.assignmentId === activeAssignmentId && job.status !== 'completed') && <details className="copy-queue copy-overview-queue teacher-copy-pages-details" open={detailsThumbnailsOpen} onToggle={(event) => setDetailsThumbnailsOpen(event.currentTarget.open)}>
        <summary>Vérifier les pages et leur orientation <span>({backgroundJobs.filter((job) => job.assignmentId === activeAssignmentId && job.status !== 'completed').length} copies)</span></summary>
        <ol className="batch-copy-queue-list">{backgroundJobs.filter((job) => job.assignmentId === activeAssignmentId && job.status !== 'completed').map((job, index) => <li key={job.id}><span className="queue-position">{index + 1}</span><div className="queue-copy-content"><span className="queue-copy-label"><strong>Aperçu de la copie {index + 1}</strong><small>{job.images.length} page(s) · {backgroundCorrectionStatusLabel(job.status)}</small></span><div className="batch-copy-page-previews" aria-label={`Pages de ${job.label}`}>{job.images.map((image, pageIndex) => { const preview = detailThumbnails[job.id]?.[pageIndex]; return <figure className="batch-copy-page-preview" key={image.fileName + '-' + pageIndex}><button type="button" className="copy-page-preview-trigger" aria-label={`Agrandir la page ${pageIndex + 1} de ${job.label}`} onClick={() => { void openQueuedCopyViewer(job.id, pageIndex); }}>{preview ? <img loading="lazy" src={`data:${preview.mimeType};base64,${preview.base64}`} alt={`Aperçu de la page ${pageIndex + 1} de ${job.label}`} /> : <span className="copy-page-thumbnail-loading" aria-hidden="true">Aperçu en cours…</span>}<span aria-hidden="true">Agrandir ↗</span></button><figcaption>Page {pageIndex + 1}{job.rotationAngles?.[pageIndex] ? ` · tournée de ${job.rotationAngles[pageIndex]}°` : ''}</figcaption><div className="copy-image-rotation-controls"><button type="button" className="text-button" aria-label={`Tourner la page ${pageIndex + 1} de ${job.label} à gauche de 90 degrés`} disabled={isPreparingSeriesCopies || rotatingQueuedPage !== null} onClick={() => { void rotateQueuedCopyPage(job, pageIndex, 270); }}>↶ 90°</button><button type="button" className="text-button" aria-label={`Tourner la page ${pageIndex + 1} de ${job.label} à droite de 90 degrés`} disabled={isPreparingSeriesCopies || rotatingQueuedPage !== null} onClick={() => { void rotateQueuedCopyPage(job, pageIndex, 90); }}>↷ 90°</button></div></figure>; })}</div></div><div className="batch-copy-actions">{(['needs-review', 'failed'].includes(job.status) || (job.status === 'reviewing' && job.completedCriteria < job.totalCriteria && job.id !== currentBackgroundJobId)) && <button type="button" className="text-button" disabled={isAnalyzing} onClick={() => { void retryQueuedCorrection(job.id); }}>Corriger</button>}<button type="button" className="text-button" disabled={isAnalyzing} onClick={() => { void loadNextQueuedCopy(job.id); }}>Ouvrir</button></div></li>)}</ol>
      </details>}

      </NotebookCopyFrame>}
  </>;
}
