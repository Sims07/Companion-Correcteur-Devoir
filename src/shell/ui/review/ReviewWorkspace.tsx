import { CopyActionIcon } from '../../../correction/ui/components/CopyActionIcon.tsx';
import { DesignSystemSelect } from '../../../shared/ui/components/DesignSystemSelect.tsx';
import { ReviewAttentionSummary } from '../../../correction/ui/components/ReviewAttentionSummary.tsx';
import { TeacherReviewAlert } from '../../../correction/ui/components/TeacherReviewAlert.tsx';
import { ReviewCriterionEvidence } from '../../../correction/ui/components/ReviewCriterionEvidence.tsx';
import { CopyAnnotationCanvas } from '../../../correction/ui/components/CopyAnnotationCanvas.tsx';
import { CopyAnnotationGenerationControls } from '../../../correction/ui/components/CopyAnnotationGenerationControls.tsx';
import { CopyAnnotationPdfPanel } from '../../../correction/ui/components/CopyAnnotationPdfPanel.tsx';
import { CopyAnnotationPanel } from '../../../correction/ui/components/CopyAnnotationPanel.tsx';
import { copyAnnotationMessage, copyPdfRubricRows, resolveCopyAnnotationDisplay } from '../../../correction/domain/copyAnnotationFeature.ts';
import { reviewExplanationContent } from '../../../correction/domain/reviewOptionalSections.ts';
import { teacherReviewStatus } from '../../../correction/domain/teacherReviewSummary.ts';
import { normalizeGradeScore, subcriterionRationale } from '../../../correction/domain/grading.ts';
import { ReviewSubcriterionPoints } from '../../../correction/ui/components/ReviewSubcriterionPoints.tsx';
import { editReviewedSubcriterionPoints, editableReviewedSubcriteria } from '../../../correction/domain/subcriterionReview.ts';
import { resolveAmbiguousPageClassification } from '../../../correction/domain/scientificPageClassification.ts';
import { getReviewAlertReasons } from '../../../correction/domain/reviewInsights.ts';
import { ZoomableImage } from '../../../shared/ui/components/ZoomableImage.tsx';
import { Button, Switch } from '../../../shared/ui/design-system/index.ts';
import { formatElapsed } from '../diagnostics/diagnosticTimings.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function ReviewWorkspace({
  copyReview, correctionOverview, correctionProgress, copyPages, teacherWorkspace, queueWorkspace,
  workspaceRoute, reviewReadiness, reviewFinalization, queueViewer, annotationActions, services, copyImport,
  reviewActions, seriesRetries, modelSettings, regrading, copyNavigator, rubricImportState,
}: Pick<WorkspaceBindings,
  'copyReview' | 'correctionOverview' | 'correctionProgress' | 'copyPages' | 'teacherWorkspace' |
  'queueWorkspace' | 'workspaceRoute' | 'reviewReadiness' | 'reviewFinalization' | 'queueViewer' |
  'annotationActions' | 'services' | 'copyImport' | 'reviewActions' | 'seriesRetries' | 'modelSettings' |
  'regrading' | 'copyNavigator' | 'rubricImportState'
>) {
  const {
    proposal, review, reviewMessage, currentCorrectionId, focusedEvidencePage, copyAnnotationsEnabled,
    copyAnnotationListOpen, setCopyAnnotationListOpen, setCopyAnnotationsEnabled, setCopyAnnotationEdit,
    annotationGeneration, copyAnnotations, copyAnnotationEdit, annotationGenerationIssue, isFinalized,
    studentIdentity, setShowOnlyFlagged, regradingCorrectionId, archivedCorrections, teacherQuestions,
    setReviewMessage, studentLabel,
  } = copyReview;
  const {
    canRetryDiagramCriteria, activeBackgroundJob, unassessedCount, criterionProgress, reviewedTotal,
    validation, currentCopyId, missingReviewCount, finishInNotebook,
  } = correctionOverview;
  const {
    isAnalyzing, analysisStage, criterionProgressMessage, readingElapsedMs, analysisElapsedMs,
    teacherAnnotations, criterionStatuses, activeCriterionId,
  } = correctionProgress;
  const {
    pageClassifications, scientificDiagramError, images, setCopyViewerPage, originalImages, transcription,
    setPageClassifications, scientificDiagramAnalysis,
  } = copyPages;
  const {
    teacherStep, showAiSettings, rubric, isScientificDiagramAssignment, setCopyOverviewFilter,
    setCopyOverviewFilterTouched, setTeacherStep, setShowAiSettings, activeAssignmentId, assignmentTitle,
  } = teacherWorkspace;
  const { currentBackgroundJobId, retryingDiagramCriterion } = queueWorkspace;
  const { interfaceMode } = workspaceRoute;
  const {
    canFinalizeTeacherReview, flaggedCriteriaIds, standaloneFlaggedCriterionCount, pendingSubcriterionCount,
    reliableCriteriaCount, unreadableCopySignal, shouldFocusExceptions, reviewFocus, orderedReviewCriteria,
    bulkEvidenceReview, canAcceptReviewInBulk,
  } = reviewReadiness;
  const { finalizeReview, verifySubcriterion, focusFirstReviewPoint } = reviewFinalization;
  const { showEvidencePage } = queueViewer;
  const {
    selectCopyAnnotation, saveCopyAnnotation, persistCopyAnnotations, startCopyAnnotationGeneration,
    placeCopyAnnotation,
  } = annotationActions;
  const { service } = services;
  const { rotateCopyPage } = copyImport;
  const { confirmReview, updateReview } = reviewActions;
  const { retryMissingDiagramCriterion } = seriesRetries;
  const { criterionByCriterion, correctionMethod } = modelSettings;
  const { regradeArchivedCorrection } = regrading;
  const { startNextCopy } = copyNavigator;
  const { question } = rubricImportState;

  return <>
      {(proposal || canRetryDiagramCriteria || isAnalyzing || review.length > 0 || Boolean(pageClassifications?.some((page) => page.kind !== 'text')) || (analysisStage === 'grading' && teacherStep === 'review')) && !(currentBackgroundJobId && activeBackgroundJob?.status === 'processing') && activeBackgroundJob?.status !== 'pending' && interfaceMode === 'teacher' && teacherStep === 'review' && <section className="review-section" onKeyDown={(event) => {
        if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && !(event.target instanceof HTMLElement && event.target.closest('.copy-annotation-panel, .copy-annotation-export-dialog'))) {
          event.preventDefault();
          if (canFinalizeTeacherReview) void finalizeReview(true);
        }
      }}>
        {reviewMessage && (showAiSettings || (!currentBackgroundJobId && !currentCorrectionId)) && <p className="copy-review-navigation-message" role="status">{reviewMessage}</p>}

        {interfaceMode !== 'teacher' && isAnalyzing && <p className="diagnostic-progress-message">{criterionProgressMessage || 'Analyse progressive en cours'}</p>}
        {interfaceMode !== 'teacher' && (readingElapsedMs !== null || analysisElapsedMs !== null) && <p className="completed-stage-timings" aria-label="Durée des étapes de traitement"><span>Lecture de l’image : {readingElapsedMs === null ? 'non mesurée' : formatElapsed(Math.round(readingElapsedMs / 1000))}</span><span>Analyse et notation : {analysisElapsedMs === null ? 'non mesurée' : formatElapsed(Math.round(analysisElapsedMs / 1000))}</span></p>}
        {scientificDiagramError && <p className="review-alert review-alert-warning" role="alert">{scientificDiagramError}</p>}

        {teacherAnnotations?.trim() && <details className="review-annotations-details"><summary>✎ {teacherAnnotations.split('\n').filter((line) => line.trim()).length} annotations repérées</summary><pre>{teacherAnnotations}</pre></details>}
        <div className="review-workspace">
          <aside className="review-source-pane" aria-labelledby="review-source-pane-title">
            <div className="review-source-heading"><h3 id="review-source-pane-title">Copie de l’étudiant</h3><p>{images.length} {images.length === 1 ? 'page' : 'pages'}</p></div>
            {images.length > 1 && <div className="review-page-navigation">
              <DesignSystemSelect aria-label="Aller à une page de la copie" value={focusedEvidencePage ?? ''} onChange={(event) => {
                if (event.target.value) showEvidencePage(Number(event.target.value));
              }}>
                <option value="" disabled>Aller à une page…</option>
                {images.map((_, index) => <option key={index} value={index + 1}>Page {index + 1} sur {images.length}</option>)}
              </DesignSystemSelect>
              <Button variant="secondary" aria-label="Agrandir la page sélectionnée" onClick={() => setCopyViewerPage((focusedEvidencePage ?? 1) - 1)}>Agrandir</Button>
            </div>}
            <CopyAnnotationPanel
              enabled={copyAnnotationsEnabled} listOpen={copyAnnotationListOpen} onListOpen={setCopyAnnotationListOpen}
              toggle={<label className="copy-annotation-switch">
                <Switch id="copy-annotation-toggle" checked={copyAnnotationsEnabled}
                  onChange={(event) => {
                    setCopyAnnotationsEnabled(event.target.checked);
                    setCopyAnnotationEdit(null);
                    setCopyAnnotationListOpen(false);
                    if (!event.target.checked) annotationGeneration.cancel();
                  }} />
                <span>Annotations</span>
              </label>}
              annotations={copyAnnotations} criteria={rubric.criteria} edit={copyAnnotationEdit}
              pages={images.length} criterionPages={proposal?.criteria}
              onEdit={setCopyAnnotationEdit} onSelect={selectCopyAnnotation} onSave={saveCopyAnnotation}
              onAdd={() => selectCopyAnnotation({
                annotation: { id: crypto.randomUUID(), message: '', status: 'accepted' },
                selecting: images.length > 0, saveOnPlacement: false,
              })}
              onDelete={(id) => { persistCopyAnnotations(copyAnnotations.filter((entry) => entry.id !== id)); setCopyAnnotationEdit(null); }}
              disabled={isAnalyzing}
              generation={<CopyAnnotationGenerationControls state={annotationGeneration.state}
                disabled={!service.generateCopyAnnotations || Boolean(annotationGenerationIssue) || !images.length || !proposal || isAnalyzing || unassessedCount > 0 || !criterionProgress.isComplete}
                onGenerate={startCopyAnnotationGeneration} onStop={annotationGeneration.cancel} label="Générer" />}
              generationIssue={annotationGenerationIssue}
            />
            <div className="review-source-pages" aria-label="Pages originales de la copie">
              {images.length > 0 ? images.map((image, index) => {
                const pageNumber = index + 1;
                const preview = isScientificDiagramAssignment
                  ? <img src={`data:${image.mimeType};base64,${image.base64}`} alt={`Page de travail ${pageNumber} de la copie`} style={{ maxWidth: '100%' }} />
                  : <ZoomableImage src={`data:${image.mimeType};base64,${image.base64}`} alt={`Page de travail ${pageNumber} de la copie`} />;
                const pageAnnotations = copyAnnotations.flatMap((annotation, number) => {
                  const display = resolveCopyAnnotationDisplay(annotation, images.length, proposal?.criteria);
                  return display?.pageNumber === pageNumber ? [{
                    id: annotation.id, number: number + 1, message: annotation.message,
                    x: display.placement?.x, y: display.placement?.y, general: display.general,
                    tone: annotation.tone, suggested: annotation.status === 'suggested',
                  }] : [];
                });
                return <figure id={`review-copy-page-${pageNumber}`} className={focusedEvidencePage === pageNumber ? 'live-copy-page evidence-page-focused' : 'live-copy-page'} key={image.fileName + '-review-' + index}>
                  <div className="evidence-image-stage">
                    {copyAnnotationsEnabled ? <CopyAnnotationCanvas
                      pageNumber={pageNumber} annotations={pageAnnotations}
                       onAnnotationClick={(id) => { if (copyAnnotationEdit) return; setCopyAnnotationListOpen(true); requestAnimationFrame(() => document.getElementById(`copy-annotation-${id}`)?.focus()); }}
                      onPlace={!isAnalyzing && copyAnnotationEdit?.selecting ? placeCopyAnnotation : undefined}
                    >{preview}</CopyAnnotationCanvas> : preview}
                    {isScientificDiagramAssignment && <Button variant="secondary" className="diagram-review-enlarge" aria-label={`Agrandir la page ${pageNumber} du schéma`} onClick={() => setCopyViewerPage(index)}>Agrandir · Zoom</Button>}
                    <div className="copy-image-rotation-controls review-image-rotation-controls"><button type="button" className="text-button" aria-label={`Réorienter la page ${pageNumber} à gauche de 90 degrés`} disabled={isAnalyzing} onClick={() => { void rotateCopyPage(index, 270); }}>↶ 90°</button><button type="button" className="text-button" aria-label={`Réorienter la page ${pageNumber} à droite de 90 degrés`} disabled={isAnalyzing} onClick={() => { void rotateCopyPage(index, 90); }}>↷ 90°</button></div>
                    {originalImages[pageNumber - 1] && originalImages[pageNumber - 1].base64 !== image.base64 && <details className="original-image-details"><summary>Voir l’image originale non tournée</summary><ZoomableImage src={`data:${originalImages[pageNumber - 1].mimeType};base64,${originalImages[pageNumber - 1].base64}`} alt={`Image originale non modifiée de la page ${pageNumber}`} /></details>}
                  </div>
                  <figcaption><span>PAGE {pageNumber}</span><span>{image.fileName || `Page ${pageNumber}`}</span></figcaption>
                </figure>;
              }) : <p className="review-source-empty">Aucune image originale disponible. Vérifiez les preuves avec prudence.</p>}
            </div>
            <details className="review-transcription">
              <summary><span><strong>Transcription de la copie</strong><small>{(activeBackgroundJob?.transcription ?? transcription) ? 'Texte disponible (consultation facultative)' : 'Aucun texte disponible'}</small></span></summary>
              {(activeBackgroundJob?.transcription ?? transcription) ? <pre className="live-transcription-text">{activeBackgroundJob?.transcription ?? transcription}</pre> : <p role="status">La correction s’appuie sur les images de la copie.</p>}
            </details>
          </aside>
          <div className="review-main-column" onKeyDown={(event) => {
            const target = event.target as HTMLElement;
            if (!target.classList.contains('review-card')) return;
            const cards = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('.review-card[tabindex="0"]'));
            const currentIndex = cards.indexOf(target);
            if (currentIndex < 0) return;
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              cards[Math.max(0, Math.min(cards.length - 1, currentIndex + (event.key === 'ArrowDown' ? 1 : -1)))]?.focus();
            } else if (event.key === 'Enter') {
              const criterionId = target.dataset.criterionId;
              if (criterionId) {
                event.preventDefault();
                const item = review.find((entry) => entry.criterionId === criterionId);
                if (item && !isAnalyzing && !isFinalized && flaggedCriteriaIds.has(item.criterionId)
                  && item.assessmentStatus !== 'not-evaluated'
                  && !item.subcriteria?.some((entry) => entry.assessmentStatus === 'not-evaluated')) confirmReview(item);
              }
            }
          }}>
        {((studentIdentity !== null && studentIdentity.confidence !== 'high') || pageClassifications?.some((page) => page.kind === 'ambiguous')) && <section className="copy-review-alert-strip" aria-label="Éléments à examiner">
          {studentIdentity && studentIdentity.confidence !== 'high' && <button type="button" className="copy-review-alert-chip" onClick={() => document.getElementById('student-label')?.focus()}>Nom à confirmer</button>}
          {pageClassifications?.filter((page) => page.kind === 'ambiguous').map((page) => <div className="copy-review-alert-chip copy-review-classification-alert" role="group" aria-label={`Classification incertaine de la page ${page.pageNumber}`} key={page.pageNumber}><span role="alert">{page.warning ?? (page.confidence < 0.75 ? `Page ${page.pageNumber} : schéma possible, confiance faible.` : `Page ${page.pageNumber} : classification incertaine, à vérifier.`)}</span><button type="button" className="secondary-button" onClick={() => setPageClassifications((current) => current ? resolveAmbiguousPageClassification(current, page.pageNumber, 'scientific-diagram') : current)}>Analyser comme schéma</button><button type="button" className="text-button" onClick={() => setPageClassifications((current) => current ? resolveAmbiguousPageClassification(current, page.pageNumber, 'text') : current)}>Ignorer</button></div>)}
        </section>}
        <ReviewAttentionSummary
          flaggedCriteriaCount={standaloneFlaggedCriterionCount}
          pendingSubcriterionCount={pendingSubcriterionCount}
          reliableCriteriaCount={reliableCriteriaCount}
          readingNeedsReview={unreadableCopySignal && !pageClassifications?.some((page) => page.kind === 'ambiguous')}
          showOnlyFlagged={shouldFocusExceptions}
          onShowOnlyFlaggedChange={setShowOnlyFlagged}
        />
            {(isAnalyzing || unassessedCount > 0 || !criterionProgress.isComplete) && <div className={`summary-panel review-score-summary ${isAnalyzing ? 'is-provisional' : ''}`} aria-live="polite">
              <strong>{isAnalyzing ? 'Note provisoire · calcul en cours' : unassessedCount > 0 ? 'Note partielle · critères non évalués' : 'Note partielle · analyse incomplète'}</strong>
              <span>{criterionProgress.completedCount > 0 ? `${reviewedTotal.toLocaleString('fr-FR')} / ${validation.maximumPoints.toLocaleString('fr-FR')} points` : 'En attente de la première note'}</span>
              {isAnalyzing && <small>Cette note n’est pas définitive et évoluera avec les prochains critères.</small>}
              <small>{criterionProgress.completedCount - unassessedCount} / {criterionProgress.totalCount} critères évalués</small>
            </div>}
        {shouldFocusExceptions && reliableCriteriaCount > 0 && <div className="review-safe-summary-row">
          <details className="review-safe-summary">
            <summary>{reliableCriteriaCount} critères sans alerte · preuves disponibles</summary>
            <ul>{review.filter((item) => reviewFocus.reliableCriteriaIds.includes(item.criterionId)).map((item) => {
              const criterion = rubric.criteria.find((entry) => entry.id === item.criterionId);
              return <li key={item.criterionId}><strong>{criterion?.title ?? item.criterionId}</strong><span>{item.teacherPoints} / {criterion?.maxPoints ?? 0} points</span><small>{item.evidence.trim().split(/\\s+/u).slice(0, 12).join(' ')}{item.evidence.trim().split(/\\s+/u).length > 12 ? '…' : ''}</small></li>;
            })}</ul>
          </details>
        </div>}
        {(isAnalyzing ? rubric.criteria : orderedReviewCriteria.filter((criterion) => !shouldFocusExceptions || flaggedCriteriaIds.has(criterion.id))).map((criterion, criterionIndex) => {
          const item = review.find((entry) => entry.criterionId === criterion.id);
          if (!item && canRetryDiagramCriteria && activeBackgroundJob
            && !activeBackgroundJob.partialCriteria.some(saved => saved.criterionId === criterion.id
              && saved.assessmentStatus !== 'not-evaluated')) {
            const retrying = retryingDiagramCriterion?.jobId === activeBackgroundJob.id;
            const retryingThisCriterion = retrying && retryingDiagramCriterion.criterionId === criterion.id;
            return <article className="panel review-card" key={criterion.id} aria-label={criterion.title}>
              <div className="review-card-heading"><div><h3>{criterion.title}</h3><p>Maximum : {criterion.maxPoints} points</p></div>
                <span className="review-result-status needs-review">Sans note</span></div>
              <p role="status">{retryingThisCriterion ? 'Préparation de la relance…' : 'L’IA n’a pas fourni de résultat exploitable pour ce critère.'}</p>
              <button type="button" className="secondary-button" disabled={retrying}
                aria-label={`Relancer le critère ${criterion.title}`}
                onClick={() => { void retryMissingDiagramCriterion(activeBackgroundJob.id, criterion.id); }}>Relancer ce critère</button>
            </article>;
          }
          if (!item) {
            const status = criterionStatuses[criterion.id];
            const active = isAnalyzing && (activeCriterionId === criterion.id || status === 'started');
            const statusLabel = status === 'failed' ? 'À vérifier' : status === 'retrying' ? 'Nouvel essai en cours' : active ? `Analyse du critère ${criterionIndex + 1} en cours…` : (criterionByCriterion || correctionMethod === 'decision') ? 'En attente de son analyse' : 'En attente du résultat global';
            return <article tabIndex={0} className={`panel review-card review-card-pending ${active ? 'is-active' : ''}`} key={criterion.id} aria-label={`Critère ${criterion.title} : ${statusLabel}`}>
              <div className="review-card-heading"><div><h3>{criterion.title}</h3><p>Maximum : {criterion.maxPoints} points</p></div><span className="review-pending-status">{statusLabel}</span></div>
              <div className="review-pending-content"><span className="live-score-placeholder" aria-hidden="true" /><div className="review-pending-skeleton" aria-hidden="true"><span /><span /><span /></div></div>
            </article>;
          }
          const isFlagged = flaggedCriteriaIds.has(item.criterionId);
          const alertReasons = getReviewAlertReasons(item, criterion?.maxPoints ?? 0);
          const pageNumber = item.pageNumber !== undefined && Number.isInteger(item.pageNumber) && item.pageNumber > 0 && item.pageNumber <= images.length ? item.pageNumber : undefined;
          const explanation = !isFlagged ? reviewExplanationContent(item, isFlagged) : null;
          const hasPendingSubcriteria = item.subcriteria?.some((entry) => entry.assessmentStatus === 'not-evaluated') ?? false;
          const scoreRows = editableReviewedSubcriteria(item, criterion);
          return <article tabIndex={0} data-criterion-id={item.criterionId} className={isFlagged ? "panel review-card is-flagged" : "panel review-card"} key={item.criterionId}>
            <div className="review-card-heading">
              <div><h3>{criterion.title}</h3></div>
              <div className="review-card-result">
                <strong>{hasPendingSubcriteria ? 'Note partielle' : item.assessmentStatus === 'not-evaluated' ? 'À noter' : item.teacherPoints.toLocaleString('fr-FR') + ' / ' + criterion.maxPoints.toLocaleString('fr-FR')}</strong>
                <span className={item.reviewedByTeacher && !isFlagged ? 'review-result-status is-confirmed' : isFlagged ? 'review-result-status needs-review' : 'review-result-status'}>{hasPendingSubcriteria ? 'Voir les sous-critères ci-dessous' : isFlagged ? item.assessmentStatus === 'not-evaluated' ? 'Note à renseigner' : 'Note proposée · à examiner' : item.reviewedByTeacher ? 'Vérifié' : item.acceptedWithoutReview ? 'Accepté sans vérification' : 'Sans alerte'}</span>
              </div>
            </div>
            {!isFlagged && pageNumber && <button type="button" className="evidence-location-button" onClick={() => showEvidencePage(pageNumber)}>Voir la page {pageNumber}</button>}
            {isFlagged && !hasPendingSubcriteria && <TeacherReviewAlert
              reasons={alertReasons}
              rationale=""
              questionForTeacher={item.questionForTeacher}
            />}
            {isFlagged && <ReviewCriterionEvidence
              criterion={item}
              title={criterion.title}
              rubricDescription={criterion.description}
              pageNumber={pageNumber}
              onShowPage={pageNumber ? () => showEvidencePage(pageNumber) : undefined}
              onResolveSubcriterion={(subcriterionId, action) => verifySubcriterion(item.criterionId, subcriterionId, action)}
              disabled={isAnalyzing}
            />}
            {explanation?.visible && <details className="review-explanation">
              <summary>Voir la preuve et la justification détaillées</summary>
            {explanation.evidence && <div className="evidence"><span>ÉLÉMENTS REPÉRÉS</span>{item.evidence.trim() && <p>{item.evidence}</p>}</div>}
            {explanation.annotation && <section className="annotation-suggestion" aria-label={`Suggestion d’annotation pour le critère ${criterion?.title ?? item.criterionId}`}>
              <div className="annotation-suggestion-heading"><span className="eyebrow">COMMENTAIRE ÉVENTUEL À REPORTER AU STYLO</span><span className="annotation-suggestion-status">Suggestion IA</span></div>
              <p className="annotation-suggestion-text">{item.annotationSuggestion}</p>
            </section>}
            {explanation.rationale && <p className="rationale">{item.rationale}</p>}

            {explanation.subcriteria && item.subcriteria && <details className="scientific-diagram-quality-details review-quality-details">
              <summary>Sous-critères · {item.subcriteria.length} évalués</summary>
              <ul>{item.subcriteria.map((subcriterion) => {
                const reason = subcriterionRationale(subcriterion);
                return <li key={subcriterion.subcriterionId}>
                  <div><strong>{subcriterion.title}</strong>
                    <span className="quality-status">{subcriterion.points} / {subcriterion.maxPoints} pt</span></div>
                  {reason && <p>{reason}</p>}
                  {subcriterion.evidence.trim() !== reason && <p>{subcriterion.evidence}</p>}
                  {subcriterion.verificationSource === 'teacher' && <small>Vérifié par le professeur</small>}
              </li>; })}</ul>
            </details>}
            {explanation.question && <p className="teacher-question"><strong>Question pour vous :</strong> {item.questionForTeacher}</p>}
            </details>}
            {Boolean(item.scientificDiagramPages?.length) && <details className="scientific-diagram-quality-details review-quality-details">
              <summary>Évaluation du schéma · pages {(item.scientificDiagramPages ?? []).join(', ') || 'à identifier'}</summary>
              <p>{item.evidence}</p>
              {item.scientificDiagramElements && !item.subcriteria && <ul>{item.scientificDiagramElements.map((element) => <li key={element.label}>
                <div><strong>{element.label}</strong><span className={`quality-status quality-status-${element.status}`}>{({ present: 'Présent', partial: 'Partiel', absent: 'Absent', uncertain: 'Incertain' })[element.status]} · {element.points} / {element.maxPoints} pt</span></div>
                <p>{element.evidence}</p>
              </li>)}</ul>}
              {!item.scientificDiagramElements && <p>{item.rationale}</p>}
            </details>}
            {scientificDiagramAnalysis?.diagrams.some((diagram) => diagram.criteria.some((result) => result.criterionId === item.criterionId)) && <details className="scientific-diagram-criterion-details"><summary>Analyse du schéma scientifique · {scientificDiagramAnalysis.diagrams.filter((diagram) => diagram.criteria.some((result) => result.criterionId === item.criterionId)).length} résultat(s)</summary>{scientificDiagramAnalysis.diagrams.filter((diagram) => diagram.criteria.some((result) => result.criterionId === item.criterionId)).map((diagram) => { const result = diagram.criteria.find((entry) => entry.criterionId === item.criterionId)!; return <article key={diagram.id}><strong>{diagram.diagramType || 'Schéma'} · page {diagram.pageNumber}</strong><p>{diagram.summary}</p><p>{result.evidence}</p><small>Confiance indicative : {Math.round(result.confidence * 100)} %{result.requiresTeacherReview ? ' · Vérification requise' : ''}</small>{diagram.uncertainties.map((uncertainty, index) => <p className="review-alert review-alert-warning" key={index}>{uncertainty}</p>)}</article>; })}{scientificDiagramAnalysis.overallUncertainties.map((uncertainty, index) => <p className="review-alert review-alert-warning" key={index}>{uncertainty}</p>)}</details>}
            {copyAnnotationsEnabled && <div className="copy-annotation-actions">
              <button type="button" className="secondary-button" disabled={isAnalyzing} onClick={() => {
                const message = copyAnnotationMessage(item);
                selectCopyAnnotation({
                  annotation: { id: crypto.randomUUID(), message, criterionId: item.criterionId, status: 'accepted' },
                  selecting: false, saveOnPlacement: false,
                });
              }}>Annoter la copie</button>
            </div>}
            <div className="review-decision-actions" role="group" aria-label={`Décision du professeur pour ${criterion.title}`}>
              <details className="review-quick-edit">
                <summary className="review-edit-toggle">
                  {scoreRows.length ? 'Modifier les points par sous-critère ou ajouter un commentaire' : hasPendingSubcriteria ? 'Saisir une note pour tout le critère' : 'Modifier la note ou ajouter un commentaire'}
                  {item.teacherComment.trim() && <span className="review-edit-comment-indicator">Commentaire renseigné</span>}
                </summary>
                {scoreRows.length > 0 && <fieldset className="review-subcriterion-scores">
                  <legend>Notes des sous-critères</legend>
                  {scoreRows.map(row => <ReviewSubcriterionPoints key={`${currentCopyId}:${row.subcriterionId}`}
                    item={row} disabled={isAnalyzing || isFinalized} onChange={value => {
                      const next = editReviewedSubcriterionPoints(item, criterion, row.subcriterionId, value);
                      if (next !== item) updateReview(item.criterionId, {
                        subcriteria: next.subcriteria, teacherPoints: next.teacherPoints, decision: next.decision,
                        assessmentStatus: next.assessmentStatus, questionForTeacher: next.questionForTeacher,
                        reviewedByTeacher: next.reviewedByTeacher, acceptedWithoutReview: next.acceptedWithoutReview,
                      });
                    }} />)}
                  <p>{hasPendingSubcriteria ? 'Des sous-critères restent à noter.' : <>Total calculé : <strong>{item.teacherPoints.toLocaleString('fr-FR')} / {criterion.maxPoints.toLocaleString('fr-FR')} pts</strong></>}</p>
                </fieldset>}
                <div className="review-controls">
                  {!scoreRows.length && hasPendingSubcriteria && <p>Saisir une note globale remplace l’arbitrage des sous-critères.</p>}
                  {!scoreRows.length && <label><span className="field-label">Votre note</span><input type="number" min={Math.min(0, criterion?.maxPoints ?? 0)} max={Math.max(0, criterion?.maxPoints ?? 0)} step="0.001" value={item.assessmentStatus === 'not-evaluated' ? '' : item.teacherPoints} placeholder={item.assessmentStatus === 'not-evaluated' ? 'À attribuer' : undefined} onChange={(event) => { if (event.target.value.trim()) updateReview(item.criterionId, { teacherPoints: normalizeGradeScore(Number(event.target.value)), decision: 'adjusted', reviewedByTeacher: false }); }} /></label>}
                  <label className="comment-field"><span className="field-label">Commentaire enseignant</span><input value={item.teacherComment} onChange={(event) => updateReview(item.criterionId, { teacherComment: event.target.value })} placeholder="Précision ou correction éventuelle" /></label>
                </div>
              </details>
              {isFlagged && !hasPendingSubcriteria && !isAnalyzing && !isFinalized && item.assessmentStatus !== 'not-evaluated' && <div className="review-confirmation-action">
                <Button variant="secondary" onClick={() => confirmReview(item)}>{item.teacherComment.trim() ? 'Confirmer la note et le commentaire' : item.decision === 'adjusted' ? 'Confirmer la note modifiée' : 'Garder la note proposée'} ({item.teacherPoints.toLocaleString('fr-FR')} / {criterion.maxPoints.toLocaleString('fr-FR')})</Button>
              </div>}
            </div>
          </article>;
        })}
        {isFinalized && <div className="panel finalized-next-actions"><div><span className="eyebrow">COPIE ARCHIVÉE</span><h3>Correction enregistrée</h3><p>Vous pouvez la consulter plus tard ou passer à la copie d’un autre étudiant sans perdre ce résultat.</p></div><div><button type="button" className="primary-button" disabled={Boolean(regradingCorrectionId)} onClick={() => { const correction = archivedCorrections.find((item) => item.id === currentCorrectionId); if (correction) void regradeArchivedCorrection(correction); }}>Recorriger la copie</button><button type="button" className="secondary-button" onClick={() => startNextCopy()}><CopyActionIcon name="next" />Corriger une autre copie</button><button type="button" className="secondary-button" onClick={() => { setCopyOverviewFilter('completed'); setCopyOverviewFilterTouched(true); setTeacherStep('overview'); setShowAiSettings(false); }}><CopyActionIcon name="open" />Voir les copies corrigées</button></div></div>}
         <details className="review-extra-tools"><summary>Questions générales et export de la correction</summary>
           <div className="questions-field"><span className="field-label">Points à vérifier avant de communiquer la note</span>{teacherQuestions.trim() ? <ul className="teacher-questions-list">{teacherQuestions.split('\n').map((line) => line.trim()).filter(Boolean).map((line, index) => <li key={index}>{line}</li>)}</ul> : <p className="no-teacher-questions">Aucune question générale. Les questions liées à un critère restent affichées sur celui-ci.</p>}</div>
           <details className="review-export"><summary>Exporter le récapitulatif (JSON)</summary><p>Conservez ou réutilisez les résultats de cette correction au format JSON.</p><button type="button" className="secondary-button" onClick={() => { const payload = { rubric, question, summary: proposal?.summary ?? '', criteria: review, questionsForTeacher: teacherQuestions.split('\n').map((line) => line.trim()).filter(Boolean), total: unassessedCount === 0 && criterionProgress.isComplete ? reviewedTotal : null, exportedAt: new Date().toISOString() }; const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })); const link = document.createElement('a'); link.href = url; link.download = 'proposition-correction.json'; link.click(); URL.revokeObjectURL(url); setReviewMessage('Récapitulatif JSON exporté.'); }}><CopyActionIcon name="download" />{isFinalized ? 'Télécharger la correction enregistrée' : 'Télécharger le récapitulatif provisoire'}</button></details>
         </details>

          <div className="copy-review-validation-bar" aria-live="polite"><div><span>{isFinalized ? 'Note validée' : bulkEvidenceReview ? 'Note proposée · preuves à vérifier' : unassessedCount > 0 || !criterionProgress.isComplete ? 'Note partielle' : 'Note proposée'}</span><strong>{bulkEvidenceReview || criterionProgress.completedCount > unassessedCount
            ? reviewedTotal.toLocaleString('fr-FR') + ' / ' + validation.maximumPoints.toLocaleString('fr-FR') : 'Aucune note'}</strong><small>{isFinalized ? 'Correction enregistrée'
              : missingReviewCount > 0 ? `${missingReviewCount} critère(s) sans note`
              : bulkEvidenceReview ? `${bulkEvidenceReview.count} sous-note(s) proposée(s) avec une preuve à vérifier`
              : teacherReviewStatus(unassessedCount, flaggedCriteriaIds.size, pendingSubcriterionCount)}</small></div><div className="copy-review-final-actions">{(isFinalized || copyAnnotationsEnabled) && service.exportCopyAnnotationPdf && !isAnalyzing && images.length > 0 && proposal && unassessedCount === 0 && criterionProgress.isComplete && <CopyAnnotationPdfPanel
                createPdf={service.exportCopyAnnotationPdf}
                key={`${activeAssignmentId}-${currentCopyId}`}
                copy={{ assignmentTitle, studentLabel, images, annotations: copyAnnotations, annotationCriterionPages: proposal.criteria, score: reviewedTotal,
                  rubricRows: copyPdfRubricRows(rubric, review, copyAnnotations),
                  maximum: validation.maximumPoints, finalized: isFinalized }}
              />}{!isFinalized && !isAnalyzing && flaggedCriteriaIds.size > 0 && <Button variant={canAcceptReviewInBulk ? 'secondary' : 'primary'} onClick={focusFirstReviewPoint}>
                {flaggedCriteriaIds.size === 1 ? 'Voir le point à vérifier' : 'Voir les points à vérifier'}
              </Button>}<button type="button" className={canFinalizeTeacherReview ? 'primary-button' : 'secondary-button'} aria-keyshortcuts="Control+Enter Meta+Enter" disabled={!canFinalizeTeacherReview} onClick={() => void finalizeReview(true)}>{isFinalized ? 'Correction validée'
                : finishInNotebook
                  ? canAcceptReviewInBulk
                    ? bulkEvidenceReview ? 'Confirmer toutes les notes proposées et revenir aux notes' : 'Accepter toutes les notes et revenir aux notes'
                    : 'Valider et revenir aux notes'
                  : 'Valider et passer à la suivante'}</button></div></div>
          </div>
        </div>
      </section>}
  </>;
}
