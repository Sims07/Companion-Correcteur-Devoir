import { IndividualBonusEditor } from '../../../correction/ui/components/IndividualBonusEditor.tsx';
import { defaultQuestion } from '../useAssignmentWorkspace.ts';
import { levels, locationOf } from '../../../correction/domain/gradebook.ts';
import { DesignSystemSelect } from '../../../shared/ui/components/DesignSystemSelect.tsx';
import { SimpleRubricPanel } from '../../../correction/ui/components/SimpleRubricPanel.tsx';
import { RosterEditor } from '../../../correction/ui/components/RosterEditor.tsx';
import { Button, Field, TextInput } from '../../../shared/ui/design-system/index.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function RubricWorkspace({
  workspaceRoute, teacherWorkspace, rubricView, gradebook, correctionOverview, rubricImportState,
  evaluationWorkspace, notebookControls, assignmentLifecycle, services, notebookReview, regrading,
  rubricEditor, copyReview, copyPages, correctionProgress,
}: Pick<WorkspaceBindings,
  'workspaceRoute' | 'teacherWorkspace' | 'rubricView' | 'gradebook' | 'correctionOverview' |
  'rubricImportState' | 'evaluationWorkspace' | 'notebookControls' | 'assignmentLifecycle' | 'services' |
  'notebookReview' | 'regrading' | 'rubricEditor' | 'copyReview' | 'copyPages' | 'correctionProgress'
>) {
  const { interfaceMode } = workspaceRoute;
  const {
    teacherStep, rubric, assignmentTitle, setAssignmentTitle, classLabel, setGradebookSelection, setClassLabel,
    assessmentDate, setAssessmentDate, assignmentDescription, setAssignmentDescription, educationLevel,
    setEducationLevel, activeAssignmentId, assessmentType, setNotebookSession, setShowAssignmentsHome,
    setShowAiSettings, setStartWithResults, setLastNotebookId, setVoiceNotebookAssignmentId, setRubric,
    setSimpleRubric, setTeacherStep,
  } = teacherWorkspace;
  const {
    assistedRubric, rubricCopiesNotice, showSimpleRubric, rubricIdentity, rubricCategory,
    renderRubricDocumentImport, rubricActionsBusy, simpleRubricLocked, rosterCount, notebookRubricReady,
    rubricHasCopies, renderAdvancedRubricEditor,
  } = rubricView;
  const { gradebookView, voiceDictationSettings, questionsForNotebook } = gradebook;
  const { validation, auditIsRunning, teacherRubricReady } = correctionOverview;
  const {
    question, setQuestion, setRubricImportMessage, setRubricImportEvents, setRubricImportProgress,
    setRubricImportFileName, setRubricImportVisionResponse, setRubricImportAnalysisResponse,
  } = rubricImportState;
  const { evaluationWorkspaceStep, evaluationJourney } = evaluationWorkspace;
  const { notebookActions, notebookDetail } = notebookControls;
  const { classifyAssignment } = assignmentLifecycle;
  const { voiceNotebook } = services;
  const { returnToNotebook } = notebookReview;
  const { appendQuestionToGradedAssignment } = regrading;
  const { updateCriterion } = rubricEditor;
  const { setProposal, setReview } = copyReview;
  const { setScientificDiagramAnalysis } = copyPages;
  const { setTeacherAnnotations } = correctionProgress;

  const individualBonus = voiceNotebook && interfaceMode === 'teacher' && teacherStep === 'rubric' &&
    <IndividualBonusEditor key={activeAssignmentId} voice={voiceNotebook} assignmentId={activeAssignmentId}
      questions={questionsForNotebook(activeAssignmentId, rubric.criteria)} disabled={rubricActionsBusy || !notebookRubricReady} />;

  return <>
      {interfaceMode === 'teacher' && teacherStep === 'rubric' && <>
        {!assistedRubric && rubricCopiesNotice}
        {!assistedRubric && showSimpleRubric && rubricIdentity}
        {!assistedRubric && gradebookView && rubricCategory}
        {!assistedRubric && <details className="assignment-details-collapsible">
          <summary><span><strong>Devoir</strong><small>{validation.maximumPoints} points · {rubric.criteria.length} critères</small></span><span className="assignment-details-edit">Modifier</span></summary>
        <section className="panel assignment-details-panel" aria-labelledby="assignment-details-title">
          <div className="panel-heading"><div><h3 id="assignment-details-title">Informations générales</h3></div></div>
          {!showSimpleRubric && <>
          <label className="field-label" htmlFor="assignment-title-main">Nom du devoir</label>
          <input id="assignment-title-main" value={assignmentTitle} onChange={(event) => setAssignmentTitle(event.target.value)} placeholder="Ex. Contrôle de biologie cellulaire — chapitre 3" />
          <div className="assignment-creation-metadata">
            <Field label="Classe" htmlFor="assignment-class-main"><TextInput id="assignment-class-main" value={classLabel}
              onChange={event => { setGradebookSelection(undefined); setClassLabel(event.currentTarget.value); }} maxLength={100} /></Field>
            <Field label="Date du devoir" htmlFor="assignment-date-main"><TextInput id="assignment-date-main" type="date" value={assessmentDate}
              onChange={event => { setGradebookSelection(undefined); setAssessmentDate(event.currentTarget.value); }} /></Field>
          </div>
          </>}
          <label className="field-label" htmlFor="assignment-description">Description et objectifs pédagogiques</label>
          <textarea id="assignment-description" rows={3} value={assignmentDescription} onChange={(event) => { const value = event.target.value; setAssignmentDescription(value); if (!question.trim() || question === defaultQuestion) setQuestion(value); }} placeholder="Ex. Vérifier la compréhension de la mitose, la capacité à interpréter un schéma et à utiliser le vocabulaire scientifique." />
          <label className="field-label" htmlFor="assignment-education-level">Niveau scolaire / universitaire</label>
          <DesignSystemSelect id="assignment-education-level" value={educationLevel} onChange={(event) => { setGradebookSelection(undefined); setEducationLevel(event.target.value); }}>
            <option value="">Choisir un niveau (facultatif)</option>{levels.includes(educationLevel) && <option>{educationLevel}</option>}
            <option value="Lycée — Seconde">Lycée — Seconde</option><option value="Lycée — Première">Lycée — Première</option><option value="Lycée — Terminale">Lycée — Terminale</option>
            <option value="Université — Licence 1">Université — Licence 1</option><option value="Université — Licence 2">Université — Licence 2</option><option value="Université — Licence 3">Université — Licence 3</option>
            <option value="Université — Master 1">Université — Master 1</option><option value="Université — Master 2">Université — Master 2</option><option value="Université — Doctorat">Université — Doctorat</option>
            <option value="Autre">Autre</option>
          </DesignSystemSelect>
          <p className="hint">Le niveau sert à calibrer les attentes : vocabulaire, profondeur du raisonnement et précision scientifique. Il ne remplace pas les critères explicites du barème.</p>
        </section>
        </details>}
      </>}

      {((interfaceMode === 'diagnostic' && evaluationWorkspaceStep === 'configuration' && evaluationJourney === 'custom') || (interfaceMode === 'teacher' && teacherStep === 'rubric')) && <>
      {!showSimpleRubric &&
      <div id={interfaceMode === 'diagnostic' ? 'evaluation-rubric' : undefined} className="workspace-heading diagnostic-setup-heading"><div><p className="eyebrow">{interfaceMode === 'teacher' ? 'ÉTAPE 1 · DEVOIR' : 'JEU D’ESSAI · BARÈME'}</p><h2>{interfaceMode === 'teacher' ? 'Devoir et barème' : 'Préparer le barème de correction'}</h2>{!showSimpleRubric && <p className="workspace-description">Le devoir identifie votre sujet ; le barème décrit comment noter les réponses.</p>}</div><span className="step-count">{validation.maximumPoints} POINTS AU TOTAL</span></div>}

      {showSimpleRubric && <SimpleRubricPanel key={`simple-${activeAssignmentId}`} criteria={rubric.criteria}
        notebook={assistedRubric ? {
          context: locationOf({ educationLevel, classLabel, assessmentDate, assessmentType }),
          onReturn: () => { setNotebookSession(undefined); setShowAssignmentsHome(true); }, identity: <>{rubricIdentity}{rubricCopiesNotice}</>, actions: notebookActions,
          onChangeCategory: type => classifyAssignment(activeAssignmentId, type),
        } : undefined}
        dictation={voiceNotebook && { voice: voiceNotebook, settings: voiceDictationSettings, onSettings: () => setShowAiSettings(true) }}
        importer={renderRubricDocumentImport()} disabled={rubricActionsBusy} locked={simpleRubricLocked}
        individualBonus={individualBonus}
        roster={voiceNotebook && <RosterEditor voice={voiceNotebook} assignmentId={activeAssignmentId} questions={questionsForNotebook(activeAssignmentId, rubric.criteria)}
          count={rosterCount} disabled={rubricActionsBusy || !notebookRubricReady} />}
        details={assistedRubric && rubricHasCopies
          ? <details key={activeAssignmentId} className="panel simple-rubric-disclosure">
            <summary>Détails pour la correction IA</summary>
            <div className="simple-rubric-advanced">{renderAdvancedRubricEditor()}</div>
          </details> : undefined}
        onAdjustScale={assistedRubric && simpleRubricLocked && notebookRubricReady ? () => {
          returnToNotebook();
          setStartWithResults('scale');
        } : undefined}
        onResults={voiceNotebook && rosterCount ? () => {
          setStartWithResults(true);
          setLastNotebookId(activeAssignmentId);
          setVoiceNotebookAssignmentId(activeAssignmentId);
          setShowAssignmentsHome(true);
        } : undefined}
        onAppendQuestion={simpleRubricLocked ? appendQuestionToGradedAssignment : undefined}
        canOpenNotebook={notebookRubricReady}
        onEdit={updateCriterion}
        onReplace={criteria => {
          setRubric(current => ({ ...current, criteria }));
          if (!criteria.length) {
            setRubricImportMessage(''); setRubricImportEvents([]); setRubricImportProgress(null);
            setRubricImportFileName(''); setRubricImportVisionResponse(''); setRubricImportAnalysisResponse('');
          }
          setProposal(null); setReview([]); setScientificDiagramAnalysis(null); setTeacherAnnotations('');
        }}
        onRemove={id => {
          setRubric(current => ({ ...current, criteria: current.criteria.filter(criterion => criterion.id !== id) }));
          setProposal(null); setReview([]); setScientificDiagramAnalysis(null); setTeacherAnnotations('');
        }}
        onCorrectCopies={assistedRubric && !teacherWorkspace.isScientificDiagramAssignment
          && correctionOverview.writtenRubric.criteria.length && teacherRubricReady ? () => {
          setNotebookSession(activeAssignmentId);
          teacherWorkspace.setCopyOverviewQuery('');
          teacherWorkspace.setCopyOverviewFilter('all');
          teacherWorkspace.setCopyOverviewFilterTouched(true);
          teacherWorkspace.setShowCopyIntake(!rubricHasCopies);
          setTeacherStep('overview');
        } : undefined}
        onOpenNotebook={voiceNotebook ? () => {
          setStartWithResults(false);
          setLastNotebookId(activeAssignmentId);
          setVoiceNotebookAssignmentId(activeAssignmentId);
          setShowAssignmentsHome(true);
        } : undefined} />}
      {showSimpleRubric
        ? !assistedRubric && <details key={`advanced-${activeAssignmentId}`} className="panel simple-rubric-disclosure">
          <summary>Détails pour la correction IA</summary>
          <div className="simple-rubric-advanced">{renderAdvancedRubricEditor()}</div>
        </details>
        : <>
          {interfaceMode === 'teacher' && <div className="ds-action-group">
            <Button variant="secondary" onClick={() => setSimpleRubric(true)}>Afficher le barème simple</Button>
            {notebookDetail && simpleRubricLocked && notebookRubricReady && <Button variant="outline" disabled={rubricActionsBusy} onClick={() => {
              returnToNotebook();
              setStartWithResults('scale');
            }}>Ajuster le barème</Button>}
          </div>}
          {individualBonus}
          {renderAdvancedRubricEditor()}
        </>}

       {interfaceMode === 'teacher' && !assistedRubric && <div className="teacher-step-footer"><span>{auditIsRunning ? 'Vérification du barème en cours : terminez-la ou arrêtez-la avant de passer aux copies.' : 'Le devoir est prêt ? Ajoutez les copies à corriger.'}</span><button type="button" className="primary-button" disabled={!teacherRubricReady || rubricActionsBusy} onClick={() => setTeacherStep('overview')}>Continuer vers les copies <span aria-hidden="true">→</span></button></div>}
      </>}
  </>;
}
