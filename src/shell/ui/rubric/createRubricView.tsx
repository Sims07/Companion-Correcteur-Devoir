import { assessmentTypes, levels } from '../../../correction/domain/gradebook.ts';
import { DiagramFactsEditor } from '../../../correction/ui/components/DiagramFactsEditor.tsx';
import { CopyActionIcon } from '../../../correction/ui/components/CopyActionIcon.tsx';
import { ContractPreparationPanel } from '../../../correction/ui/components/ContractPreparationPanel.tsx';
import { QuestionContractEditor } from '../../../correction/ui/components/QuestionContractEditor.tsx';
import { FilePicker } from '../../../shared/ui/components/FilePicker.tsx';
import { DirectRubricExperiment } from '../../../correction/ui/DirectRubricExperiment.tsx';
import { DesignSystemSelect } from '../../../shared/ui/components/DesignSystemSelect.tsx';
import { getRubricSubcriteria } from '../../../correction/domain/rubric.ts';
import { partitionScientificRubric } from '../../../correction/domain/scientificRubricRouting.ts';
import { planBatchRegrading } from '../../../correction/application/regradingJob.ts';
import { RubricReusePanel } from '../../../correction/ui/components/RubricReusePanel.tsx';
import { RubricExportPanel } from '../../../correction/ui/components/RubricExportPanel.tsx';
import { RubricAuditPanel, RubricCriterionEnrichments, RubricCriterionEnrichmentCount } from '../../../correction/ui/components/RubricAuditPanel.tsx';
import { RubricBaselineRestoreControl } from '../../../correction/ui/components/RubricBaselineRestoreControl.tsx';
import { validNotebookQuestions } from '../../../correction/domain/voiceNotebook.ts';
import { RubricImportPanel } from '../../../correction/ui/components/RubricImportPanel.tsx';
import { SubcriteriaSuggestionPanel } from '../../../correction/ui/components/SubcriteriaSuggestionPanel.tsx';
import { Button, Field, StatusNotice, TextInput } from '../../../shared/ui/design-system/index.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function createRubricView({
  workspaceRoute, teacherWorkspace, correctionProgress, correctionOverview, rubricImportState, gradebook,
  services, copyReview, queueWorkspace, regrading, rubricEditor, teacherModels, modelSettings, copyPages,
}: Pick<WorkspaceBindings,
  'workspaceRoute' | 'teacherWorkspace' | 'correctionProgress' | 'correctionOverview' | 'rubricImportState' |
  'gradebook' | 'services' | 'copyReview' | 'queueWorkspace' | 'regrading' | 'rubricEditor' | 'teacherModels' |
  'modelSettings' | 'copyPages'
>) {
  const { interfaceMode, visibility } = workspaceRoute;
  const {
    simpleRubric, activeAssignmentId, rubric, teacherStep, assignmentProfiles, setShowCopyIntake,
    setTeacherStep, assessmentType, setGradebookSelection, setAssessmentType, assignmentTitle,
    setAssignmentTitle, classLabel, setClassLabel, assessmentDate, setAssessmentDate, educationLevel,
    setEducationLevel, setRubric,
  } = teacherWorkspace;
  const { busy, setTeacherAnnotations } = correctionProgress;
  const {
    auditIsRunning, hasUntitledTeacherCriteria, inNotebookSession, copyNavigation, validation,
    rubricReadyForWorkspace, rubricWorkspaceErrors, teacherRubricReady,
  } = correctionOverview;
  const {
    rubricFileImporting, rubricImageImporting, rubricImportEvents, rubricImportProgress, rubricImportFileName,
    rubricImportAbortController, rubricImportVisionResponse, rubricImportAnalysisResponse, rubricImportMessage,
    rubricImportTone, expandedCriterionId, setExpandedCriterionId,
  } = rubricImportState;
  const { questionsForNotebook, gradebookView, readGradebookNotebook } = gradebook;
  const { voiceNotebook, service } = services;
  const { archivedCorrectionsForActiveAssignment, setProposal, setReview } = copyReview;
  const { allBackgroundJobs, isStartingSeriesCorrections } = queueWorkspace;
  const { openAssignmentInstruction } = regrading;
  const {
    importRubricFileFromInput, importRubricImageFromInput, addCriterion, updateCriterion,
  } = rubricEditor;
  const { teacherSettings, teacherVisionModel, teacherGenerationModel } = teacherModels;
  const { generativeModel, analysisThinking } = modelSettings;
  const { subjectTranscription, setScientificDiagramAnalysis } = copyPages;

  const showSimpleRubric = interfaceMode === 'teacher' && simpleRubric;
  const rubricActionsBusy = busy || auditIsRunning || rubricFileImporting || rubricImageImporting;
  const notebookRubricReady = !hasUntitledTeacherCriteria && validNotebookQuestions(
    questionsForNotebook(activeAssignmentId, rubric.criteria),
  );
  const assistedRubric = showSimpleRubric && teacherStep === 'rubric' && gradebookView && Boolean(voiceNotebook)
    && (inNotebookSession || !copyNavigation.copies.length);
  let simpleRubricLocked = false;
  let rosterCount = 0;
  if ((showSimpleRubric || inNotebookSession) && teacherStep === 'rubric' && voiceNotebook) {
    try {
      const profile = assignmentProfiles.find(item => item.id === activeAssignmentId);
      const saved = profile ? readGradebookNotebook(profile) : voiceNotebook.load(activeAssignmentId);
      rosterCount = saved?.copies.length ?? 0;
      simpleRubricLocked = Boolean(saved?.scaleRevision || saved?.copies.some(copy => Object.keys(copy.points).length > 0));
    } catch { simpleRubricLocked = true; }
  }

  const rubricHasCopies = copyNavigation.copies.length > 0;
  const rubricCopiesNotice = rubricHasCopies && <section className="rubric-existing-copies-warning" role="note" aria-label="Conséquences des modifications du barème">
    <div><strong>Des copies sont déjà enregistrées pour ce devoir.</strong>
      <p>Le barème des copies en cours ou déjà corrigées ne change pas automatiquement. Pour appliquer de nouvelles règles de correction, recorrigez les copies concernées.</p></div>
    <div className="ds-action-group rubric-regrade-actions">
      <Button variant="secondary" onClick={() => { setShowCopyIntake(false); setTeacherStep('overview'); }}>Retourner au suivi des copies</Button>
      {planBatchRegrading(activeAssignmentId, archivedCorrectionsForActiveAssignment, allBackgroundJobs).count > 0 &&
        <Button variant="quiet" disabled={rubricActionsBusy || isStartingSeriesCorrections}
          onClick={() => { setShowCopyIntake(false); setTeacherStep('overview'); openAssignmentInstruction(); }}>Recorriger les copies</Button>}
    </div>
  </section>;
  const rubricCategory = <Field label="Type d’évaluation" htmlFor="rubric-category">
    <DesignSystemSelect id="rubric-category" value={assessmentType ?? ''} onChange={event => { setGradebookSelection(undefined); setAssessmentType(assessmentTypes.find(t => t === event.target.value)); }}>
      <option value="">À classer</option>{assessmentTypes.map(value => <option key={value}>{value}</option>)}
    </DesignSystemSelect>
  </Field>;
  const rubricIdentity = <section className="panel rubric-identity" aria-label="Devoir et classe">
    <Field label={assistedRubric ? "Intitulé du devoir" : "Nom du devoir"} htmlFor="rubric-name"><TextInput id="rubric-name" value={assignmentTitle}
      onChange={event => setAssignmentTitle(event.currentTarget.value)} /></Field>
    <Field label="Classe" htmlFor="rubric-class"><TextInput id="rubric-class" value={classLabel} maxLength={100}
      onChange={event => { setGradebookSelection(undefined); setClassLabel(event.currentTarget.value); }} /></Field>
    <Field label={assistedRubric ? "Date de l’évaluation" : "Date du devoir"} htmlFor="rubric-date"><TextInput id="rubric-date" type="date" value={assessmentDate}
      onChange={event => { setGradebookSelection(undefined); setAssessmentDate(event.currentTarget.value); }} /></Field>
    {assistedRubric && <Field label="Niveau" htmlFor="rubric-level">
      <DesignSystemSelect id="rubric-level" value={educationLevel} onChange={event => { setGradebookSelection(undefined); setEducationLevel(event.target.value); }}>
        {[...new Set([...levels, 'Autre', educationLevel])].map(value => <option key={value} value={value}>{value || 'Non renseigné'}</option>)}
      </DesignSystemSelect>
    </Field>}
    {assistedRubric && rubricCategory}
  </section>;

  const renderRubricDocumentImport = () => (<details className="rubric-import rubric-document-import"><summary>Importer un barème depuis un document</summary><div className="rubric-document-import-content">
          <label className="field-label" htmlFor="rubric-file">Importer un barème existant (PDF, Excel (.xlsx), CSV, TXT, Markdown ou JSON)</label>
          <FilePicker id="rubric-file" accept=".pdf,.xlsx,.csv,.txt,.md,.json" disabled={rubricActionsBusy} onFilesSelected={(files) => { void importRubricFileFromInput(files?.[0]); }} title="Importer un document de barème" description={rubricFileImporting ? "Lecture du fichier en cours…" : "PDF, Excel, CSV, TXT, Markdown ou JSON"} actionLabel={rubricFileImporting ? "Analyse en cours…" : "Parcourir les fichiers"} />
          <p className="hint">Un import réussi remplace les questions du barème. Vérifiez ensuite les questions, les points et le total.</p>
          {interfaceMode === 'teacher' && visibility.laboratory && service.readRubricPdfDirectly && <DirectRubricExperiment key={activeAssignmentId}
            read={service.readRubricPdfDirectly} settings={{ ...teacherSettings, visionModel: teacherVisionModel }} disabled={rubricActionsBusy} />}
          <label className="field-label" htmlFor="rubric-image-file">Ou importer une photo / un scan du barème (JPEG, PNG, WebP)</label>
          <FilePicker id="rubric-image-file" accept="image/jpeg,image/png,image/webp" disabled={rubricActionsBusy} onFilesSelected={(files) => { void importRubricImageFromInput(files?.[0]); }} title="Importer une photo ou un scan" description="JPEG, PNG ou WebP · ou PDF multipage" actionLabel={rubricImageImporting ? 'Lecture en cours…' : 'Choisir une image'} compact />
          <p className="hint">{rubricImageImporting ? 'Lecture du barème en cours…' : 'Les pages sont analysées ensemble et le barème est extrait au format structuré. Vérifiez toujours le résultat avant utilisation.'}</p>
          {rubricImportEvents.length > 0 && <section className={`rubric-import-progress ${rubricImportProgress?.stage === 'error' ? 'has-error' : ''}`} aria-label="Étapes de l’import du barème" aria-live="polite">
            <div className="rubric-import-progress-heading"><strong>Import du barème</strong><span>{rubricImportFileName}</span></div>
            {rubricImageImporting && <button type="button" className="secondary-button" onClick={() => rubricImportAbortController.current?.abort()} aria-label="Arrêter l’import du barème">Arrêter l’import</button>}
            {(() => {
              const stage = rubricImportProgress?.stage;
              const failed = stage === 'error';
              const readingDone = Boolean(rubricImportVisionResponse) && ['structuring', 'response', 'parsing', 'complete'].includes(stage ?? '');
              const extractionStarted = ['structuring', 'response', 'parsing', 'complete'].includes(stage ?? '');
              const extractionDone = stage === 'complete';
              return <ol className="rubric-import-steps">
                <li className={`rubric-import-step ${readingDone ? 'is-complete' : !extractionStarted && !failed ? 'is-active' : ''}`}>
                  <span className="rubric-import-step-number" aria-hidden="true">{readingDone ? '✓' : '1'}</span>
                  <div className="rubric-import-step-content">
                    <strong>1. Lecture du document</strong>
                    <p>{readingDone ? 'Lecture terminée : le texte reconnu est consultable ci-dessous.' : failed && !extractionStarted ? 'La lecture a rencontré une erreur.' : 'Le modèle de vision lit les pages dans leur ordre.'}</p>
                    {rubricImportProgress && !readingDone && !extractionStarted && <p className="rubric-import-step-status" role="status">{rubricImportProgress.message}</p>}
                    {rubricImportVisionResponse ? <details className="rubric-import-raw-response">
                      <summary>Voir le texte lu par le modèle de vision</summary>
                      <p>Transcription brute de « {teacherVisionModel} », avant structuration du barème.</p>
                      <pre>{rubricImportVisionResponse}</pre>
                      <button type="button" className="button-secondary" onClick={() => { void navigator.clipboard?.writeText(rubricImportVisionResponse); }}>Copier la transcription</button>
                    </details> : <p className="rubric-import-step-hint">Le texte reconnu apparaîtra ici dès que la lecture sera disponible.</p>}
                  </div>
                </li>
                <li className={`rubric-import-step ${extractionDone ? 'is-complete' : extractionStarted ? 'is-active' : ''}`}>
                  <span className="rubric-import-step-number" aria-hidden="true">{extractionDone ? '✓' : '2'}</span>
                  <div className="rubric-import-step-content">
                    <strong>2. Extraction du barème</strong>
                    <p>{extractionDone ? 'Extraction terminée : les critères et les points sont éditables ci-dessous.' : extractionStarted ? 'Le modèle d’analyse structure la transcription en critères, descriptions et points.' : 'Cette étape démarre après la lecture de toutes les pages.'}</p>
                    {extractionStarted && !extractionDone && rubricImportProgress && <p className="rubric-import-step-status" role="status">{rubricImportProgress.message}</p>}
                    {rubricImportAnalysisResponse ? <details className="rubric-import-raw-response">
                      <summary>Voir le JSON brut extrait</summary>
                      <p>Réponse de « {generativeModel} » avant validation, y compris si le JSON ou certains critères sont invalides.</p>
                      <pre>{rubricImportAnalysisResponse}</pre>
                      <button type="button" className="button-secondary" onClick={() => { void navigator.clipboard?.writeText(rubricImportAnalysisResponse); }}>Copier le JSON</button>
                    </details> : <p className="rubric-import-step-hint">Le JSON extrait apparaîtra ici après l’analyse.</p>}
                  </div>
                </li>
              </ol>;
            })()}
            <details className="rubric-import-event-log">
              <summary>Afficher le journal détaillé de l’import</summary>
              <ol className="rubric-import-progress-events">{rubricImportEvents.map((event, index) => <li key={`${index}-${event}`}>{event}</li>)}</ol>
            </details>
            {rubricImportProgress?.stage === 'complete' && <p className="rubric-import-progress-review">Vérifiez le résultat extrait dans les champs modifiables ci-dessous, puis comparez chaque critère et ses points avec le document original avant de valider le barème.</p>}
          </section>}
          {rubricImportMessage && <StatusNotice tone={rubricImportTone}>{rubricImportMessage}</StatusNotice>}
        </div></details>);

  const renderAdvancedRubricEditor = () => <>
      {interfaceMode === 'teacher' && <nav className="rubric-section-links" aria-label="Accès direct dans le barème">
        <a href="#rubric-title">Modifier le barème</a>
        {validation.valid && <a href="#rubric-audit-heading">{auditIsRunning ? 'Suivre la vérification IA' : 'Vérification IA'}</a>}
        <a href="#rubric-transfer-heading">Réutiliser, importer ou exporter</a>
      </nav>}
      <div className={interfaceMode === "teacher" ? "atelier-rubric-grid" : "atelier-rubric-grid is-diagnostic"}>
      <section className={interfaceMode === "teacher" ? "panel rubric-editor atelier-rubric-editor" : "panel rubric-editor"}>
        <div className="rubric-assignment-context"><span className="eyebrow">BARÈME ASSOCIÉ AU DEVOIR</span><strong>{assignmentTitle.trim() || 'Devoir sans titre'}</strong><p>Vous pouvez donner au barème un nom différent de celui du devoir.</p></div>
        <label className="field-label" htmlFor="rubric-title">Nom du barème (distinct du devoir)</label>
        <input id="rubric-title" value={rubric.title} placeholder="Ex. Barème du contrôle de biologie" onChange={(event) => { setRubric((current) => ({ ...current, title: event.target.value })); setProposal(null); }} />
        {rubric.criteria.length === 0 && <div className="rubric-empty-state" role="status"><strong>Le barème n’est pas encore défini</strong><p>Importez un barème existant ou ajoutez les critères et leurs points ci-dessous. La correction restera indisponible tant qu’un barème valide n’est pas prêt.</p></div>}
        {!showSimpleRubric && renderRubricDocumentImport()}
        <ContractPreparationPanel key={activeAssignmentId} assignmentId={activeAssignmentId ?? 'current'} rubric={rubric} service={service} settings={{ ...teacherSettings, visionModel: teacherVisionModel, analysisModel: teacherGenerationModel, thinking: analysisThinking, correctionMethod: 'generative' }} disabled={busy || rubricFileImporting || rubricImageImporting} existingDocument={subjectTranscription || rubricImportVisionResponse} onApply={(next) => { setRubric(next); setProposal(null); setReview([]); setScientificDiagramAnalysis(null); }} />
        <div className="rubric-editor-toolbar"><button type="button" className="primary-button" onClick={() => addCriterion()}><CopyActionIcon name="add" />Ajouter un critère</button><span className={rubricReadyForWorkspace ? 'validation valid' : 'validation invalid'}>{rubricReadyForWorkspace ? '✓ Barème cohérent' : rubricWorkspaceErrors}</span></div>
        <div className="criteria-list">
          {rubric.criteria.map((criterion, criterionIndex) => <details className="criterion-editor" key={criterion.id} open={expandedCriterionId === criterion.id}>
            <summary className="criterion-editor-summary" onClick={(event) => { event.preventDefault(); setExpandedCriterionId((current) => current === criterion.id ? null : criterion.id); }}><span className="atelier-criterion-index" aria-hidden="true">{String(criterionIndex + 1).padStart(2, "0")}</span><span><strong>{criterion.title.trim() || 'Critère sans titre'}</strong><small> · {getRubricSubcriteria(criterion).length} sous-critère(s)</small><RubricCriterionEnrichmentCount rubric={rubric} assignmentId={activeAssignmentId} criterionId={criterion.id} /></span><span>{criterion.maxPoints} pt · {expandedCriterionId === criterion.id ? '⌃' : '⌄'}</span></summary>
            <div className="criterion-editor-content"><div className="criterion-fields">
              <label><span className="field-label">Critère</span><input value={criterion.title} onChange={(event) => updateCriterion(criterion.id, { title: event.target.value })} /></label>
              <label><span className="field-label">Description / attendus (inclut les clarifications appliquées)</span><textarea rows={2} value={criterion.description} onChange={(event) => updateCriterion(criterion.id, { description: event.target.value })} /></label>
            </div>
            <label className="points-field"><span className="field-label">Points max.</span><input type="number" min="0" step="0.5" value={criterion.maxPoints} onChange={(event) => updateCriterion(criterion.id, { maxPoints: Number(event.target.value) })} /></label>
            <label className="criterion-visual-toggle"><input type="checkbox" checked={partitionScientificRubric({ title: rubric.title, criteria: [criterion] }).diagramCriteria.length > 0} onChange={(event) => updateCriterion(criterion.id, { analysisMode: event.target.checked ? 'scientific-diagram' : 'text', ...(event.target.checked ? { correctionContract: undefined } : {}) })} /><span><strong>Analyse de schéma scientifique</strong><small>Évaluer ce critère sur l’image avec Vision, jamais sur la transcription.</small></span></label>
            <QuestionContractEditor criterion={criterion} onChange={(patch) => updateCriterion(criterion.id, patch)} />
            <div className="subcriteria-editor">
              <strong>Sous-critères (facultatifs)</strong>
              <SubcriteriaSuggestionPanel criterion={criterion} onApply={(patch) => updateCriterion(criterion.id, patch)} />
              {getRubricSubcriteria(criterion).map((subcriterion, index) => <div className="criterion-fields" key={subcriterion.id}>
                <label><span className="field-label">Sous-critère</span><input aria-label={`Sous-critère ${index + 1} — ${criterion.title}`} value={subcriterion.title} onChange={(event) => updateCriterion(criterion.id, { subcriteria: getRubricSubcriteria(criterion).map((item, itemIndex) => itemIndex === index ? { ...item, title: event.target.value } : item), expectedElements: undefined })} /></label>
                <label><span className="field-label">Précisions (facultatif)</span><input aria-label={`Précisions du sous-critère ${index + 1} — ${criterion.title}`} value={subcriterion.description} onChange={(event) => updateCriterion(criterion.id, { subcriteria: getRubricSubcriteria(criterion).map((item, itemIndex) => itemIndex === index ? { ...item, description: event.target.value } : item), expectedElements: undefined })} /></label>
                <label className="points-field"><span className="field-label">Points</span><input type="number" min="0" step="0.001" value={subcriterion.maxPoints} onChange={(event) => updateCriterion(criterion.id, { subcriteria: getRubricSubcriteria(criterion).map((item, itemIndex) => itemIndex === index ? { ...item, maxPoints: Number(event.target.value) } : item), expectedElements: undefined })} /></label>
                {(criterion.analysisMode === 'scientific-diagram' || subcriterion.diagramFacts) && <DiagramFactsEditor
                  label={subcriterion.title} facts={subcriterion.diagramFacts} onChange={diagramFacts => updateCriterion(criterion.id, {
                    subcriteria: getRubricSubcriteria(criterion).map(item => item.id === subcriterion.id ? { ...item, diagramFacts } : item),
                    expectedElements: undefined,
                  })} />}
                <button type="button" className="icon-button" aria-label={`Supprimer le sous-critère ${subcriterion.title || index + 1}`} onClick={() => updateCriterion(criterion.id, { subcriteria: getRubricSubcriteria(criterion).filter((_, itemIndex) => itemIndex !== index), expectedElements: undefined })}>×</button>
              </div>)}
              <div className="rubric-actions">
                <button type="button" className="secondary-button" onClick={() => updateCriterion(criterion.id, { subcriteria: [...getRubricSubcriteria(criterion), { id: crypto.randomUUID(), title: '', description: '', maxPoints: 0 }], expectedElements: undefined })}><CopyActionIcon name="add" />Ajouter un sous-critère</button>
                <button type="button" className="secondary-button" disabled={getRubricSubcriteria(criterion).length === 0} onClick={() => { const items = getRubricSubcriteria(criterion); const count = items.length; const unit = count ? Math.floor((criterion.maxPoints / count) * 1000) / 1000 : 0; updateCriterion(criterion.id, { subcriteria: items.map((item, index) => ({ ...item, maxPoints: index === count - 1 ? Number((criterion.maxPoints - unit * (count - 1)).toFixed(3)) : unit })), expectedElements: undefined }); }}><CopyActionIcon name="distribute" />Répartir également</button>
              </div>
              {getRubricSubcriteria(criterion).length > 0 && <p className={Math.abs(getRubricSubcriteria(criterion).reduce((sum, item) => sum + item.maxPoints, 0) - criterion.maxPoints) < 0.0001 ? 'validation valid' : 'validation invalid'}>Total des sous-critères : {getRubricSubcriteria(criterion).reduce((sum, item) => sum + item.maxPoints, 0)} / {criterion.maxPoints} points{Math.abs(getRubricSubcriteria(criterion).reduce((sum, item) => sum + item.maxPoints, 0) - criterion.maxPoints) >= 0.0001 ? ' · Le total doit correspondre au maximum du critère.' : ''}</p>}
            </div>
            <RubricCriterionEnrichments rubric={rubric} assignmentId={activeAssignmentId} criterionId={criterion.id}
              onChange={(next) => { setRubric(next); setProposal(null); setReview([]); setScientificDiagramAnalysis(null); }} />
            <button className="icon-button" type="button" aria-label={`Supprimer ${criterion.title}`} onClick={() => setRubric((current) => ({ ...current, criteria: current.criteria.filter((item) => item.id !== criterion.id) }))}>×</button>
            </div></details>)}
        </div>
        {interfaceMode === 'diagnostic' && <RubricExportPanel rubric={rubric} />}
      </section>
      {interfaceMode === 'teacher' && <aside className="atelier-rubric-synthesis" aria-label="Synthèse du barème">
        <p className="eyebrow">SYNTHÈSE</p>
        <h3>{teacherRubricReady ? 'Un barème prêt à corriger' : 'Un barème à compléter'}</h3>
        <dl>
          <div><dt>Critères définis</dt><dd>{rubric.criteria.length} critère{rubric.criteria.length > 1 ? 's' : ''}</dd></div>
          <div><dt>Total de points</dt><dd>{validation.maximumPoints.toLocaleString('fr-FR')} points</dd></div>
          <div><dt>Niveau pédagogique</dt><dd>{assignmentProfiles.find((profile) => profile.id === activeAssignmentId)?.educationLevel || 'Non renseigné'}</dd></div>
        </dl>
        <div className={teacherRubricReady ? 'atelier-rubric-synthesis-status is-ready' : 'atelier-rubric-synthesis-status is-incomplete'}>
          <strong>{teacherRubricReady ? '✓ Barème cohérent' : 'À vérifier avant la correction'}</strong>
          <span>{teacherRubricReady ? 'Les critères et leurs points sont définis.' : hasUntitledTeacherCriteria ? 'Donnez un intitulé à chaque critère.' : 'Complétez les critères et vérifiez leurs points.'}</span>
        </div>
        <RubricBaselineRestoreControl key={activeAssignmentId} rubric={rubric} assignmentId={activeAssignmentId}
          disabled={auditIsRunning} onRestore={(restored) => {
            setRubric(restored); setProposal(null); setReview([]); setScientificDiagramAnalysis(null);
          }} />
      </aside>}
      </div>

      {interfaceMode === 'teacher' && teacherRubricReady && <RubricAuditPanel key={activeAssignmentId} rubric={rubric} assignmentId={activeAssignmentId} endpoint={teacherSettings.endpoint} apiKey={teacherSettings.apiKey} model={teacherGenerationModel} thinking={teacherSettings.thinking === true} onApply={(clarified) => { setRubric(clarified); setProposal(null); setReview([]); setScientificDiagramAnalysis(null); }} />}

      {interfaceMode === 'teacher' && <section className="panel atelier-rubric-secondary-tools" aria-labelledby="rubric-transfer-heading">
        <h3 id="rubric-transfer-heading" tabIndex={-1}>Réutiliser, importer ou exporter des critères</h3>
          <div className="atelier-rubric-secondary-content">
            <RubricReusePanel assignments={assignmentProfiles} activeAssignmentId={activeAssignmentId} rubric={rubric} onReuse={(criteria) => { setRubric((current) => ({ ...current, criteria: [...current.criteria, ...criteria] })); setProposal(null); setReview([]); setScientificDiagramAnalysis(null); setTeacherAnnotations(''); setExpandedCriterionId(criteria[0]?.id ?? null); }} />
            <RubricImportPanel rubric={rubric} onImport={(criteria) => { setRubric((current) => ({ ...current, criteria: [...current.criteria, ...criteria] })); setProposal(null); setReview([]); setScientificDiagramAnalysis(null); setTeacherAnnotations(''); }} />
            <RubricExportPanel rubric={rubric} />
          </div>
      </section>}

  </>;

  return {
    assistedRubric, rubricCopiesNotice, showSimpleRubric, rubricIdentity, rubricCategory,
    renderRubricDocumentImport, rubricActionsBusy, simpleRubricLocked, rosterCount, notebookRubricReady,
    rubricHasCopies, renderAdvancedRubricEditor,
  };
}
