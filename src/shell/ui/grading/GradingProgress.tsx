import { CorrectionExecutionDetails } from '../../../correction/ui/components/CorrectionExecutionDetails.tsx';
import { describeExecution } from '../../../correction/domain/operationalConfiguration.ts';
import { CopyActionIcon } from '../../../correction/ui/components/CopyActionIcon.tsx';
import { QuestionScopePreview } from '../../../correction/ui/components/QuestionContractEditor.tsx';
import { CopyReviewHeader } from '../../../correction/ui/components/CopyReviewHeader.tsx';
import { ZoomableImage } from '../../../shared/ui/components/ZoomableImage.tsx';
import { ActiveCopyProcessingWorkspace } from '../../../correction/ui/components/ActiveCopyProcessingWorkspace.tsx';
import { formatElapsed } from '../diagnostics/diagnosticTimings.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function GradingProgress({
  workspaceRoute, teacherWorkspace, copyReview, queueWorkspace, correctionOverview, correctionProgress,
  diagnosticHistory, reviewReadiness, rubricImportState, copyPages, gradingSession, operationStop,
  seriesRetries, archiveEditor, copyNavigator,
}: Pick<WorkspaceBindings,
  'workspaceRoute' | 'teacherWorkspace' | 'copyReview' | 'queueWorkspace' | 'correctionOverview' |
  'correctionProgress' | 'diagnosticHistory' | 'reviewReadiness' | 'rubricImportState' | 'copyPages' |
  'gradingSession' | 'operationStop' | 'seriesRetries' | 'archiveEditor' | 'copyNavigator'
>) {
  const { interfaceMode, error } = workspaceRoute;
  const {
    teacherStep, archivedExecution, foregroundExecution, assignmentTitle, isScientificDiagramAssignment,
    setTeacherStep, rubric, showAiSettings,
  } = teacherWorkspace;
  const {
    currentCorrectionId, foregroundDraft, studentLabel, isFinalized, proposal, review, reviewMessage,
  } = copyReview;
  const { currentBackgroundJobId, correctionSessionMode } = queueWorkspace;
  const {
    activeBackgroundJob, validation, compactReview, currentDraftNavigationItem, reviewPosition,
    reviewTotalCopies, reviewedTotal, unassessedCount, copyNavigation, currentCopyId,
  } = correctionOverview;
  const {
    timingHistory, busy, analysisStage, isAnalyzing, estimatedRemainingSeconds, elapsedSeconds, pageProgress,
    criterionProgressPosition, criterionStatuses, activeCriterionId, modelResponseStarted,
    lastModelLoadDurationMs, activeAiWave, criterionProgressMessage, isStoppingOperation,
  } = correctionProgress;
  const { currentTimingRecordId } = diagnosticHistory;
  const { setupChecks, gradingModelsReady, subjectReady } = reviewReadiness;
  const { question, setQuestion } = rubricImportState;
  const { images, transcription, setCopyViewerPage, correctionMode, subjectTranscription } = copyPages;
  const { gradeCopies } = gradingSession;
  const { stopCurrentOperations, preparingCopy } = operationStop;
  const { retryQueuedCorrection } = seriesRetries;
  const { renameDisplayedCopy } = archiveEditor;
  const { openCopyNavigationItem } = copyNavigator;

  return <>
      {interfaceMode === 'teacher' && teacherStep === 'review' && <CorrectionExecutionDetails
        execution={archivedExecution?.id === currentCorrectionId ? archivedExecution?.execution
          : currentBackgroundJobId && activeBackgroundJob?.executionSnapshot ? describeExecution(activeBackgroundJob.executionSnapshot, activeBackgroundJob.diagramFallbacks)
            : timingHistory.find(item => item.id === currentTimingRecordId)?.execution
              ?? (foregroundExecution.current ? describeExecution(foregroundExecution.current) : undefined)} />}
      {interfaceMode === 'teacher' && teacherStep === 'copy' && correctionSessionMode === 'individual' && <section className="panel question-panel teacher-launch-panel">
        {interfaceMode === 'teacher' && <div className="teacher-launch-heading"><div><p className="eyebrow">LANCER LA CORRECTION</p><h2>{assignmentTitle.trim() || 'Devoir de biologie'}</h2><p>La proposition est retenue par défaut. Vous pouvez ajuster les notes et commentaires, sans validation obligatoire.</p></div><span className="launch-ready-count">{setupChecks.filter((item) => item.ready).length}/{setupChecks.length} prêts</span></div>}
        <details className="copy-advanced-options copy-instructions"><summary>Consigne de l’exercice</summary>
          <label className="field-label" htmlFor="grading-question">Consigne / question de l’exercice</label>
          <textarea id="grading-question" rows={3} value={question} onChange={(event) => setQuestion(event.target.value)} />
        </details>
        <button className="primary-button grade-button" aria-busy={busy} disabled={busy || !foregroundDraft.ready || !images.length || !gradingModelsReady || !validation.valid || !subjectReady} onClick={() => void gradeCopies()}>{busy ? (interfaceMode === 'teacher' ? analysisStage === 'checking' ? 'Préparation de la correction…' : analysisStage === 'reading' ? 'Lecture de la copie…' : 'Correction en cours…' : 'Analyse locale en cours…')  : interfaceMode === 'teacher' ? (isScientificDiagramAssignment ? 'Corriger le schéma' : 'Corriger') : transcription ? 'Relancer l’analyse sans relire les images' : 'Lire puis analyser les copies'}</button>
        {interfaceMode === 'teacher' && <p className="launch-footnote">Après l’analyse, la proposition est retenue automatiquement. Les alertes restent visibles et vous pouvez ajuster chaque note si nécessaire.</p>}
      </section>}
      {interfaceMode === 'teacher' && teacherStep === 'copy' && correctionSessionMode === 'individual' && <div className="teacher-copy-footer"><button type="button" className="secondary-button" onClick={() => setTeacherStep('rubric')}><CopyActionIcon name="back" />Revoir le barème</button><span>Une seule copie à la fois · ajustement facultatif des propositions</span></div>}

      {interfaceMode === 'teacher' && isAnalyzing && <section className="analysis-progress teacher-progress-card" role="status" aria-live="polite" aria-atomic="true">
        <div className="analysis-spinner" aria-hidden="true" />
        <div className="analysis-progress-copy">
          <div className="teacher-progress-heading"><div><p className="eyebrow">ESPACE ENSEIGNANT</p><h2>Correction en cours</h2></div><span className="step-count">{estimatedRemainingSeconds === null ? `${formatElapsed(elapsedSeconds)} écoulées` : `Environ ${Math.ceil(estimatedRemainingSeconds / 60)} min restantes · ${formatElapsed(elapsedSeconds)} écoulées`}</span></div>
          <div className="teacher-progress-phases" aria-label="Progression de la correction">
            <div className={analysisStage === 'checking' ? 'teacher-progress-phase current' : 'teacher-progress-phase complete'}><span>{analysisStage === 'checking' ? '1' : '✓'}</span><div><strong>Préparation</strong><small>{analysisStage === 'checking' ? 'Préparation du traitement' : 'Terminée'}</small></div></div>
            {isScientificDiagramAssignment ? (
              <div className={analysisStage === 'grading' ? 'teacher-progress-phase current' : 'teacher-progress-phase'}><span>2</span><div><strong>Analyse directe du schéma</strong><small>{analysisStage === 'grading' ? `${images.length} page${images.length > 1 ? 's' : ''} en cours d’analyse` : 'À venir'}</small></div></div>
            ) : <>
            <div className={analysisStage === 'reading' ? 'teacher-progress-phase current' : analysisStage === 'grading' ? 'teacher-progress-phase complete' : 'teacher-progress-phase'}><span>{analysisStage === 'grading' ? '✓' : '2'}</span><div><strong>Lecture de la copie</strong><small>{analysisStage === 'reading' ? `Lecture · page ${Object.keys(pageProgress).length ? Math.max(...Object.keys(pageProgress).map(Number)) : 1}/${images.length}` : analysisStage === 'grading' ? `${Object.values(pageProgress).filter((status) => status === 'completed' || status === 'doubtful').length}/${images.length} pages lues` : 'À venir'}</small></div></div>
            <div className={analysisStage === 'grading' ? 'teacher-progress-phase current' : 'teacher-progress-phase'}><span>3</span><div><strong>Correction</strong><small>{analysisStage === 'grading' ? `Critère ${criterionProgressPosition?.index ?? Math.min(rubric.criteria.length, Object.values(criterionStatuses).filter((status) => status === 'completed').length + (activeCriterionId ? 1 : 0))}/${criterionProgressPosition?.total ?? rubric.criteria.length}` : 'À venir'}</small></div></div>
            </>}
          </div>
          {((analysisStage === 'reading' && !modelResponseStarted && lastModelLoadDurationMs === null && Object.keys(pageProgress).length <= 1) || (analysisStage === 'grading' && !modelResponseStarted && lastModelLoadDurationMs === null && !Object.values(criterionStatuses).includes('completed'))) && <p className="teacher-progress-hint">{analysisStage === 'reading' ? 'Chargement du modèle de lecture, cela peut prendre quelques minutes' : 'Chargement du modèle d’analyse, cela peut prendre quelques minutes'} · {formatElapsed(elapsedSeconds)} écoulées.</p>}
          {isAnalyzing && activeAiWave && <p role="status">Vague {activeAiWave.number} · {activeAiWave.count} appels actifs</p>}
          {criterionProgressMessage && !criterionProgressMessage.startsWith('Chargement du modèle') && <p className="teacher-progress-hint">{criterionProgressMessage}</p>}
          {lastModelLoadDurationMs !== null && <p className="teacher-progress-hint">Chargement réel du modèle : {formatElapsed(Math.round(lastModelLoadDurationMs / 1000))}.</p>}
          {isScientificDiagramAssignment ?
            <div className="teacher-progress-page-list" aria-label="Pages prises en compte dans la correction directe">{images.map((image, index) => <span key={`${image.fileName}-${index}`}>Page {index + 1} / {images.length} · incluse dans l’analyse</span>)}</div>
            : <div className="teacher-progress-page-list" aria-label="État de lecture des pages">{images.map((image, index) => { const status = pageProgress[index + 1]; return <span className={status === 'doubtful' ? 'is-doubtful' : status === 'completed' ? 'is-complete' : ''} key={`${image.fileName}-${index}`}>{status === 'completed' ? '✓' : status === 'doubtful' ? '!' : '·'} Page {index + 1}</span>; })}</div>}
          <div className="context-stop-action"><button type="button" className="context-stop-button" onClick={() => { void stopCurrentOperations(); }} disabled={isStoppingOperation}>{isStoppingOperation ? 'Arrêt en cours…' : 'Arrêter cette correction'}</button></div>
          {Object.entries(pageProgress).filter(([, status]) => status === 'doubtful').map(([page]) => <p className="teacher-progress-warning" key={page}>Page {page} : lecture douteuse. <button type="button" className="text-button" onClick={() => setCopyViewerPage(Number(page) - 1)}>Voir la page</button> avant de valider la correction.</p>)}
        </div>
        <div className="analysis-timer" aria-label={`Temps écoulé : ${formatElapsed(elapsedSeconds)}`}><span>TEMPS ÉCOULÉ</span><strong>{formatElapsed(elapsedSeconds)}</strong></div>
      </section>}

      {isAnalyzing && interfaceMode === 'teacher' && (analysisStage === 'reading' || isScientificDiagramAssignment) && <section className="live-copy-preview panel" aria-labelledby="live-copy-preview-title">
        <div className="live-preview-heading"><div><p className="eyebrow">{isScientificDiagramAssignment ? 'ÉTAPE 2 · ANALYSE VISUELLE' : 'ÉTAPE 1 · LECTURE'}</p><h3 id="live-copy-preview-title">{isScientificDiagramAssignment ? 'Le schéma en cours de correction' : 'La copie en cours de lecture'}</h3><p>{isScientificDiagramAssignment ? 'La copie originale reste visible pendant toute l’analyse directe, sans transcription OCR.' : 'Consultez les pages et le texte reconnu côte à côte.'}</p></div><span className="live-preview-state">{isScientificDiagramAssignment ? 'Analyse visuelle en cours' : 'Lecture en cours'}</span></div>
        <div className={isScientificDiagramAssignment ? "live-copy-layout is-direct-diagram" : "live-copy-layout"}>
          <div className="live-copy-pages" aria-label="Pages de la copie importée">
            {images.map((image, index) => <figure className="live-copy-page" key={image.fileName + '-' + index}>
              <ZoomableImage src={`data:${image.mimeType};base64,${image.base64}`} alt={isScientificDiagramAssignment ? `Page ${index + 1} du schéma en cours de correction` : `Page ${index + 1} de la copie en cours de lecture`} />
              <figcaption><span>PAGE {index + 1}</span><span>{image.fileName || `Page ${index + 1}`}</span></figcaption>
            </figure>)}
          </div>
          {!isScientificDiagramAssignment && <details className="live-transcription-panel teacher-transcription-details"><summary><span className="live-panel-icon" aria-hidden="true">Aa</span><strong>Afficher la transcription</strong><small>{transcription ? 'Texte disponible' : 'En attente de lecture'}</small></summary>
            {transcription ? <pre className="live-transcription-text">{transcription}</pre> : <div className="live-transcription-placeholder" role="status"><span className="live-text-skeleton" /><span className="live-text-skeleton short" /><span className="live-text-skeleton" /><p>Le texte apparaîtra après la lecture.</p></div>}
          </details>}
        </div>
      </section>}

      {interfaceMode === 'teacher' && teacherStep === 'copy' && (transcription || (correctionMode === 'separate' && subjectTranscription)) && <section className="transcription-review" aria-labelledby="transcription-review-title">
        <details>
          <summary id="transcription-review-title">
            <span><strong>Vérifier le texte lu par l’IA</strong><small>Relisez la transcription pour repérer les erreurs de lecture avant de vous fier à la correction.</small></span>
            <span className="transcription-review-action">Afficher le texte</span>
          </summary>
          <div className="transcription-review-content">
            {correctionMode === 'separate' && subjectTranscription && <section className="transcription-text-block">
              <h3>Texte du sujet de référence</h3>
              <pre>{subjectTranscription}</pre>
            </section>}
            {transcription && <section className="transcription-text-block">
              <h3>Texte de la copie étudiante</h3>
              <pre>{transcription}</pre>
              <QuestionScopePreview criteria={rubric.criteria} transcription={transcription} />
            </section>}
          </div>
        </details>
      </section>}

      {currentBackgroundJobId && activeBackgroundJob?.status === 'processing' && interfaceMode === 'teacher' && teacherStep === 'review' && (
        <ActiveCopyProcessingWorkspace job={activeBackgroundJob} pages={images} studentLabel={studentLabel} onStopCorrections={() => { void stopCurrentOperations(); }} isStoppingCorrections={isStoppingOperation} />
      )}

      {error && <div className="error-banner" role="alert"><strong>Une action est nécessaire</strong><p>{error}</p></div>}

      {currentBackgroundJobId && activeBackgroundJob?.status === 'failed' && interfaceMode === 'teacher' && teacherStep === 'review' && <section className="analysis-progress teacher-progress-card" role="alert">
        <div className="analysis-progress-copy">
          <h2>Correction interrompue</h2>
          <p>L’IA n’a pas terminé cette copie. Vous pouvez relancer sa correction ; la copie sera relue depuis le début.</p>
          <button type="button" className="primary-button" onClick={() => { void retryQueuedCorrection(activeBackgroundJob.id); }}>Relancer la correction</button>
        </div>
      </section>}

      {activeBackgroundJob?.status === 'pending' && interfaceMode === 'teacher' && teacherStep === 'review' && <section className="analysis-progress teacher-progress-card" role="status"><strong>{preparingCopy?.id === activeBackgroundJob.id ? 'Préparation de cette copie' : 'Copie en attente de correction'}</strong><p>{preparingCopy?.id === activeBackgroundJob.id ? 'Le modèle IA se prépare. La lecture commencera ensuite.' : activeBackgroundJob.holdForTeacher ? 'La copie a été ajoutée sans analyse. Lancez la correction depuis le suivi des copies quand les pages sont prêtes.' : 'La copie sera analysée lorsque viendra son tour. Aucune note n’a encore été attribuée.'}</p></section>}
      {(teacherStep === 'copy' || teacherStep === 'progress' || teacherStep === 'review') && (currentBackgroundJobId || currentCorrectionId || (compactReview && currentDraftNavigationItem)) && activeBackgroundJob?.status !== 'processing' && interfaceMode === 'teacher' && !showAiSettings && <section className="review-section copy-navigation-only">
        <CopyReviewHeader studentLabel={studentLabel} onStudentLabelChange={(value) => { void renameDisplayedCopy(value); }} position={reviewPosition} totalCopies={reviewTotalCopies}
          status={isFinalized ? 'Corrigée' : currentDraftNavigationItem ? currentDraftNavigationItem.status : activeBackgroundJob?.status === 'pending' ? 'En attente' : activeBackgroundJob?.status === 'failed' || activeBackgroundJob?.status === 'needs-review' || (activeBackgroundJob?.status === 'reviewing' && activeBackgroundJob.completedCriteria < activeBackgroundJob.totalCriteria) ? 'À reprendre' : 'À vérifier'}
          score={isFinalized || (proposal && review.length > 0 && activeBackgroundJob?.status !== 'pending') ? reviewedTotal : null} scoreIncomplete={unassessedCount > 0 || review.length !== rubric.criteria.length} maximumPoints={validation.maximumPoints} isFinalized={isFinalized}
          copies={copyNavigation.copies} activeCopyId={currentCopyId}
          onChooseCopy={(id) => { void openCopyNavigationItem(id); }} navigationDisabled={isAnalyzing}
          canPrevious={Boolean(copyNavigation.previousCopy)} canNext={Boolean(copyNavigation.nextCopy)}
          previousLabel={copyNavigation.previousCopy ? copyNavigation.previousCopy.label + ' · ' + copyNavigation.previousCopy.status : null}
          nextLabel={copyNavigation.nextCopy ? copyNavigation.nextCopy.label + ' · ' + copyNavigation.nextCopy.status : null}
          onPrevious={() => { if (copyNavigation.previousCopy) void openCopyNavigationItem(copyNavigation.previousCopy.id); }}
          onNext={() => { if (copyNavigation.nextCopy) void openCopyNavigationItem(copyNavigation.nextCopy.id); }}
        />
        {reviewMessage && <p className="copy-review-navigation-message" role="status">{reviewMessage}</p>}
      </section>}
  </>;
}
