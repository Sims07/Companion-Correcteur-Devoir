import { CopyPageViewer } from '../../../correction/ui/components/CopyPageViewer.tsx';
import { Button, Checkbox, Dialog } from '../../../shared/ui/design-system/index.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function ReviewDialogs({
  copyReview, correctionOverview, reviewFinalization, reviewReadiness, correctionProgress, rubricEditor,
  copyPages, copyImport, queueWorkspace, queueViewer,
}: Pick<WorkspaceBindings,
  'copyReview' | 'correctionOverview' | 'reviewFinalization' | 'reviewReadiness' | 'correctionProgress' |
  'rubricEditor' | 'copyPages' | 'copyImport' | 'queueWorkspace' | 'queueViewer'
>) {
  const { reviewOverride, isFinalized, setReviewOverride } = copyReview;
  const { currentCopyId } = correctionOverview;
  const { focusFirstReviewPoint, finalizeReview } = reviewFinalization;
  const { bulkEvidenceReview, flaggedCriteriaIds } = reviewReadiness;
  const {
    pendingTeacherAnnotationReview, teacherAnnotationReviewDecisions, setTeacherAnnotationReviewDecisions,
    isAnalyzing,
  } = correctionProgress;
  const { finishTeacherAnnotationReview } = rubricEditor;
  const {
    copyViewerPage, images, setCopyViewerPage, manualRotationAngles, queuedViewer, setQueuedViewer,
  } = copyPages;
  const { rotateCopyPage } = copyImport;
  const { queuedViewerJob, isPreparingSeriesCopies, rotatingQueuedPage } = queueWorkspace;
  const { rotateQueuedCopyPage, closeQueuedCopyViewer } = queueViewer;

  return <>
      {reviewOverride && reviewOverride.copyId === currentCopyId && !isFinalized && <Dialog
        title="Valider sans tout vérifier ?"
        onClose={() => setReviewOverride(null)}
        actions={<>
          <Button variant="secondary" onClick={() => {
            setReviewOverride(null);
            requestAnimationFrame(focusFirstReviewPoint);
          }}>Revenir aux points à vérifier</Button>
          <Button onClick={() => {
            const { advance } = reviewOverride;
            setReviewOverride(null);
            void finalizeReview(advance, true);
          }}>Accepter les notes et valider</Button>
        </>}
      >
        {bulkEvidenceReview && <p>{bulkEvidenceReview.count} sous-note(s) ont été proposées mais leur preuve reste incertaine. Les confirmer en bloc conserve les points et ne marque pas les preuves comme vérifiées.</p>}
        <p>{flaggedCriteriaIds.size === 1 ? 'Il reste un critère à vérifier.' : `Il reste ${flaggedCriteriaIds.size} critères à vérifier.`} Cette action accepte en une fois les notes affichées, sans les modifier. Les critères non revus restent signalés comme acceptés sans vérification individuelle.</p>
      </Dialog>}
      {pendingTeacherAnnotationReview.length > 0 && <Dialog
        title="Vérifier les annotations incertaines"
        subtitle={pendingTeacherAnnotationReview.length + ' élément(s) à confirmer'}
        size="wide"
        dismissible={false}
        actions={<div className="annotation-review-actions"><span>Vous gardez la main sur les ajustements de la correction.</span><Button onClick={finishTeacherAnnotationReview}>Confirmer et poursuivre</Button></div>}
      >
        <div className="annotation-review-content">
          <p>Le modèle a repéré des marques dont l’origine n’est pas certaine. Par défaut, elles restent dans la transcription et peuvent être prises en compte dans la correction. Cochez uniquement celles qui ont bien été ajoutées par le professeur : elles seront retirées du texte noté.</p>
          {pendingTeacherAnnotationReview.map((candidate) => <Checkbox className="annotation-review-option" key={candidate.id}
            checked={teacherAnnotationReviewDecisions[candidate.id] === true}
            onChange={(event) => setTeacherAnnotationReviewDecisions((current) => ({ ...current, [candidate.id]: event.target.checked }))}
          >
            <strong>{candidate.text}</strong>
            <small>Page {candidate.page} · {candidate.location || 'Emplacement non précisé'} · Confiance {candidate.confidence === 'medium' ? 'moyenne' : 'faible'}</small>
            <small>Cocher si cette marque provient du professeur et non de l’étudiant.</small>
          </Checkbox>)}
        </div>
      </Dialog>}
      {copyViewerPage !== null && images[copyViewerPage] && <CopyPageViewer
        pages={images}
        pageIndex={copyViewerPage}
        onPageChange={setCopyViewerPage}
        onRotate={(pageIndex, degrees) => { void rotateCopyPage(pageIndex, degrees); }}
        onClose={() => setCopyViewerPage(null)}
        rotationDisabled={isAnalyzing}
        rotationDegrees={manualRotationAngles[copyViewerPage] ?? 0}
      />}
      {queuedViewer && queuedViewerJob && queuedViewerJob.images[queuedViewer.pageIndex] && <CopyPageViewer
        key={queuedViewer.jobId}
        pages={queuedViewerJob.images}
        pageIndex={queuedViewer.pageIndex}
        copyLabel={queuedViewerJob.label}
        onPageChange={(pageIndex) => setQueuedViewer({ jobId: queuedViewer.jobId, pageIndex })}
        onRotate={(pageIndex, degrees) => { void rotateQueuedCopyPage(queuedViewerJob, pageIndex, degrees); }}
        onClose={closeQueuedCopyViewer}
        rotationDisabled={isPreparingSeriesCopies || rotatingQueuedPage !== null || queuedViewerJob.status === 'completed'}
        rotationDegrees={queuedViewerJob.rotationAngles?.[queuedViewer.pageIndex] ?? 0}
      />}
  </>;
}
