import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const stylesheet = readFileSync(new URL('../src/shared/ui/styles.css', import.meta.url), 'utf8');
const correctionFlowStylesheet = readFileSync(new URL('../src/correction/ui/correctionFlow.css', import.meta.url), 'utf8');
const modelSelectStylesheet = readFileSync(new URL('../src/shared/ui/modelSelect.css', import.meta.url), 'utf8');
const designSystemControls = readFileSync(new URL('../src/shared/ui/design-system/controls.css', import.meta.url), 'utf8');
const memoryStylesheet = readFileSync(new URL('../src/correction/ui/localMemory.css', import.meta.url), 'utf8');
const memoryComponent = readFileSync(new URL('../src/correction/ui/LocalMemoryCompanion.tsx', import.meta.url), 'utf8');
const mainEntry = readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf8');
const appComponent = readFileSync(new URL('../src/shell/ui/App.tsx', import.meta.url), 'utf8');
const reviewAttentionSummary = readFileSync(new URL('../src/correction/ui/components/ReviewAttentionSummary.tsx', import.meta.url), 'utf8');
const observabilityComponent = readFileSync(new URL('../src/shell/ui/ObservabilityDashboard.tsx', import.meta.url), 'utf8');
const observabilityStyles = readFileSync(new URL('../src/shared/ui/observability.css', import.meta.url), 'utf8');
const copyIntakeComponent = readFileSync(new URL('../src/correction/ui/components/TeacherCopyIntake.tsx', import.meta.url), 'utf8');
const dropdownComponent = readFileSync(new URL('../src/shared/ui/components/DesignSystemSelect.tsx', import.meta.url), 'utf8');

describe('UI design system', () => {
  it('shows every criterion beside the original copy and labels the evolving score as provisional', () => {
    expect(appComponent).toContain('criterionStatuses');
    expect(appComponent).toContain('review-card-pending');
    expect(appComponent).toContain('Analyse du critère ${criterionIndex + 1} en cours…');
    expect(appComponent).toContain('Note provisoire · calcul en cours');
    expect(appComponent).toContain('Cette note n’est pas définitive');
    expect(appComponent).toContain('review.length !== rubric.criteria.length');
    expect(appComponent).not.toContain('Réponse du modèle</strong>');
    expect(appComponent).not.toContain('live-analysis-output');
    expect(correctionFlowStylesheet).toContain('.review-card-pending.is-active');
    expect(correctionFlowStylesheet).toContain('.review-score-summary.is-provisional');
  });

  it('presents rubric import as separate reading and extraction steps with inspectable raw outputs', () => {
    expect(appComponent).toContain('aria-label="Étapes de l’import du barème"');
    expect(appComponent).toContain('1. Lecture du document');
    expect(appComponent).toContain('2. Extraction du barème');
    expect(appComponent).toContain('Voir le texte lu par le modèle de vision');
    expect(appComponent).toContain('Voir le JSON brut extrait');
    expect(appComponent).toContain('Afficher le journal détaillé de l’import');
    expect(appComponent).toContain('Arrêter l’import du barème');
    expect(appComponent).toContain('rubricImportAbortController.current?.abort()');
    expect(stylesheet).toContain('.rubric-import-steps');
    expect(stylesheet).toContain('.rubric-import-step.is-active');
    expect(stylesheet).toContain('.rubric-import-step.is-complete');
    expect(stylesheet).toContain('@media(max-width:520px)');
  });


  it('does not present a location hint as a handwritten comment', () => {
    expect(appComponent).toContain('{explanation.annotation && <section className="annotation-suggestion"');
    expect(appComponent).toContain('reviewExplanationContent(item, isFlagged');
    expect(appComponent).not.toContain('{(item.annotationSuggestion || item.locationHint) && <section className="annotation-suggestion"');
  });

  it('defines a shared spacing scale', () => {
    expect(stylesheet).toContain('--space-1: 4px');
    expect(stylesheet).toContain('--space-8: 32px');
  });

  it('provides visible keyboard focus states for interactive controls', () => {
    expect(stylesheet).toContain('button:focus-visible');
    expect(stylesheet).toContain('input:focus-visible');
    expect(stylesheet).toContain('textarea:focus-visible');
    expect(stylesheet).toContain('outline: 3px solid');
  });

  it('adapts the layout for narrow mobile viewports', () => {
    expect(stylesheet).toContain('@media (max-width: 560px)');
    expect(stylesheet).toContain('@media (max-width: 380px)');
    expect(stylesheet).toContain('.view-switch-button { flex: 1;');
  });

  it('respects reduced-motion preferences', () => {
    expect(stylesheet).toContain('@media (prefers-reduced-motion: reduce)');
    expect(stylesheet).toContain('animation-duration: .01ms');
  });

  it('gives the correction workflow an explicit visual hierarchy and breathing room', () => {
    expect(correctionFlowStylesheet).toContain('.workspace-heading .eyebrow');
    expect(correctionFlowStylesheet).toContain('.correction-mode-panel,\n.subject-panel {\n  margin-bottom: var(--flow-space-4);');
    expect(correctionFlowStylesheet).toContain('.correction-mode-options {\n  display: grid;\n  grid-template-columns: repeat(2, minmax(0, 1fr));\n  gap: var(--flow-space-4);');
    expect(correctionFlowStylesheet).toContain('.setup-grid {\n  gap: var(--flow-space-5);');
    expect(correctionFlowStylesheet).toContain('.question-panel {\n  margin-top: var(--flow-space-5);');
  });

  it('creates breadcrumb, section tabs and a collapsible copy rail for the teacher workspace', () => {
    expect(correctionFlowStylesheet).toContain('.teacher-flow-shell {');
    expect(correctionFlowStylesheet).toContain('grid-template-columns: minmax(0, 1fr);');
    expect(correctionFlowStylesheet).toContain('.teacher-workspace-navigation {');
    expect(correctionFlowStylesheet).toContain('.teacher-breadcrumb');
    expect(correctionFlowStylesheet).toContain('.teacher-workspace-tabs');
    expect(correctionFlowStylesheet).toContain('.teacher-content-column.has-copy-rail');
    expect(correctionFlowStylesheet).toContain('.teacher-copy-rail');
    expect(correctionFlowStylesheet).toContain('.teacher-copy-rail.is-collapsed');
    expect(correctionFlowStylesheet).toContain('.teacher-ai-settings-button.is-required');
    expect(correctionFlowStylesheet).toContain('.teacher-workspace-processing');
    expect(correctionFlowStylesheet).toContain('@media (max-width: 720px)');
    expect(correctionFlowStylesheet).toContain('@media (prefers-reduced-motion: reduce)');
  });

  it('turns correction-mode radios into distinct selectable cards', () => {
    expect(correctionFlowStylesheet).toContain('.correction-mode-option {');
    expect(correctionFlowStylesheet).toContain('.correction-mode-option.selected {');
    expect(correctionFlowStylesheet).toContain('.correction-mode-option input[type="radio"] {');
    expect(correctionFlowStylesheet).toContain('.correction-mode-option small {');
  });

  it('keeps the correction flow readable on mobile and with reduced motion', () => {
    expect(correctionFlowStylesheet).toContain('@media (max-width: 760px)');
    expect(correctionFlowStylesheet).toContain('@media (max-width: 430px)');
    expect(correctionFlowStylesheet).toContain('@media (prefers-reduced-motion: reduce)');
  });

  it('gives correction rules a clear hierarchy instead of a compact catch-all panel', () => {
    expect(memoryStylesheet).toContain('.memory-panel{position:fixed');
    expect(memoryStylesheet).toContain('width:min(560px');
    expect(memoryStylesheet).toContain('.memory-correction-select{height:48px');
    expect(memoryStylesheet).toContain('.memory-section{border-top:1px solid');
    expect(memoryStylesheet).toContain('.memory-step{display:grid');
    expect(memoryStylesheet).toContain('@media(max-width:600px)');
    expect(memoryComponent).toContain('Correction active');
    expect(memoryComponent).toContain('Barème utilisé');
    expect(memoryComponent).toContain('Décision à conserver');
    expect(memoryComponent).toContain('Réutiliser cette décision avec le barème');
    expect(memoryComponent).toContain('+ Nouvelle correction');
  });

  it('styles Ollama model selectors through the shared design-system control contract', () => {
    expect(mainEntry).toContain("import './shared/ui/modelSelect.css';");
    expect(mainEntry).toContain("import './shared/ui/design-system/tokens.css';");
    expect(mainEntry).toContain("import './shared/ui/design-system/controls.css';");
    expect(appComponent).toContain('id="diagnostic-strategy"');
    expect(appComponent).toContain('value={diagnosticStrategy}');
    expect(modelSelectStylesheet).not.toContain('.ollama-panel select {');
    expect(modelSelectStylesheet).toContain('var(--ds-color-border)');
    expect(designSystemControls).toContain('select:not([multiple])');
    expect(designSystemControls).toContain('appearance: none;');
    expect(designSystemControls).toContain('min-height: 44px;');
    expect(designSystemControls).toContain('border-radius: var(--ds-radius-md)');
    expect(designSystemControls).toContain('box-shadow: var(--ds-shadow-control)');
    expect(designSystemControls).toContain('select.design-system-select:focus-visible');
    expect(designSystemControls).toContain('@media (max-width: 560px)');
    expect(designSystemControls).toContain('@media (prefers-reduced-motion: reduce)');
  });

  it('keeps the original copy beside progressive criterion results during teacher analysis', () => {
    expect(appComponent).toContain('className="live-copy-preview panel"');
    expect(appComponent).toContain('live-copy-layout is-direct-diagram');
    expect(appComponent).toContain("analysisStage === 'reading' || isScientificDiagramAssignment");
    expect(appComponent).toContain('Analyse directe du schéma');
    expect(appComponent).toContain('Le schéma en cours de correction');
    expect(appComponent).toContain('!isScientificDiagramAssignment && <details className="live-transcription-panel');
    expect(correctionFlowStylesheet).toContain('.live-copy-layout.is-direct-diagram');
    expect(appComponent).toContain('Page ${index + 1} de la copie en cours de lecture');
    expect(appComponent).toContain('className="live-transcription-panel teacher-transcription-details"');
    expect(appComponent).toContain('Afficher la transcription');
    expect(appComponent).toContain('review-card-pending');
    expect(appComponent).toContain('activeCriterionId === criterion.id');
    expect(appComponent).toContain('review-score-summary');
    expect(correctionFlowStylesheet).toContain('.live-copy-page img');
    expect(correctionFlowStylesheet).toContain('.live-transcription-text');
    expect(correctionFlowStylesheet).toContain('.review-card-pending.is-active');
    expect(correctionFlowStylesheet).toContain('@media(prefers-reduced-motion:reduce)');
  });
  it('keeps the teacher entry journey focused on Devoir, Copies and Vérification', () => {
    expect(appComponent).toContain("getTeacherEntryStep(readActiveAssignmentProfile().rubric)");
    expect(appComponent).toContain("teacherStep === 'rubric' && <>");
    expect(appComponent).toContain('className="assignment-details-collapsible"');
    expect(appComponent).toContain('className="copy-advanced-options"');
    expect(appComponent).toContain("isScientificDiagramAssignment ? 'Corriger le schéma' : 'Corriger'");
    expect(appComponent).toContain('void queueCurrentCopy(); else void gradeCopies();');
    expect(appComponent).toContain('Valider et passer à la suivante');
    expect(appComponent).toContain("event.key === 'ArrowDown' || event.key === 'ArrowUp'");
    expect(appComponent).toContain("event.key === 'Enter'");
    expect(stylesheet).toContain('.assignment-details-collapsible');
    expect(stylesheet).toContain('.copy-advanced-options');
    expect(stylesheet).toContain('.review-card[tabindex="0"]:focus-visible');
  });

  it('provides an explicit local copy queue for serial grading', () => {
    expect(appComponent).toContain('function queueCurrentCopy()');
    expect(appComponent).toContain('function loadNextQueuedCopy(jobId?: string)');
    expect(appComponent).toContain('function enqueueBackgroundCopy(files: FileList | readonly File[] | null, start?: boolean, subjectFiles?: File[])');
    expect(appComponent).toContain('<TeacherCopyIntake');
    expect(copyIntakeComponent).toContain('id="teacher-copy-intake-files"');
    expect(copyIntakeComponent).toContain('Plusieurs fichiers pour une copie');
    expect(appComponent).toContain('retryQueuedCorrection(job.id)');
    expect(appComponent).toContain("currentAssignment.kind === 'scientific-diagram' ? 'scientific-diagram-direct' : undefined");
    expect(appComponent).toContain('Mettre cette copie en file d’attente');
    expect(appComponent).toContain('Copies du devoir');
    expect(appComponent).toContain('COPIES À SUIVRE');
    expect(appComponent).not.toContain('TRAITEMENT EN ARRIÈRE-PLAN');
    expect(appComponent).toContain('backgroundCorrectionStatusLabel(job.status)');
    expect(appComponent).toContain('backgroundService.listJobs');
    expect(appComponent).not.toContain('copyQueue');
    expect(correctionFlowStylesheet).toContain('.copy-queue');
    expect(correctionFlowStylesheet).toContain('.queue-position');
  });

  it('prioritizes actionable review alerts and keeps original copy evidence available during grading', () => {
    expect(appComponent).toContain('copy-review-alert-strip');
    expect(appComponent).toContain('getReviewFocus(review, rubric.criteria)');
    expect(appComponent).toContain('flaggedCriteriaIds.size');
    expect(appComponent).toContain('aria-label="Éléments à examiner"');
    expect(appComponent).not.toContain('Afficher les ${reviewInsights.flaggedCriteriaIds.length} critères à vérifier');
    expect(appComponent).toContain('className="review-workspace"');
    expect(appComponent).toContain('className="review-source-pane"');
    expect(appComponent).toContain('Copie de l’étudiant');
    expect(appComponent).toContain('className="review-transcription"');
    expect(appComponent).not.toContain('showSourceEvidence');
    expect(appComponent).toContain('Analyser comme schéma');
    expect(appComponent).toContain('resolveAmbiguousPageClassification');
    expect(appComponent).toContain('Ignorer');
    expect(appComponent).toContain('<ReviewAttentionSummary');
    expect(reviewAttentionSummary).toContain('Lecture à vérifier sur l’image');
    expect(appComponent).not.toContain('correction-batch-progress');
    expect(appComponent).toContain('Valider et passer à la suivante');
    expect(appComponent).toContain('copy-overview-queue');
    expect(appComponent).toContain('Valider et passer à la suivante');
    expect(appComponent).toContain('Corriger une autre copie');
    expect(correctionFlowStylesheet).toContain('.review-alerts');
    expect(correctionFlowStylesheet).toContain('.review-workspace { display: grid;');
    expect(correctionFlowStylesheet).toContain('.review-source-pane { position: sticky;');
    expect(correctionFlowStylesheet).toContain('.review-score-summary { position: sticky;');
    expect(correctionFlowStylesheet).toContain('@media (max-width: 720px)');
    expect(stylesheet).toContain('.copy-review-validation-bar');
  });

  it('makes multiple local assignments discoverable from the assignment library', () => {
    expect(appComponent).toContain('assignmentProfilesKey');
    expect(appComponent).toContain('function createNewAssignment(details: NewAssignmentDetails)');
    expect(appComponent).toContain('function switchAssignment(profile: AssignmentProfile)');
    expect(appComponent).toContain('assignments={assignmentProfiles}');
    expect(appComponent).toContain('onCreate={(details) => { createNewAssignment(details); setShowAssignmentsHome(false); }}');
    expect(appComponent).toContain('onDuplicate={duplicateAssignment}');
    expect(appComponent).toContain('onOpen={resumeAssignment}');
    expect(appComponent).toContain('lastTeacherPages.current.get(profile.id)');
    // The advanced list resumes the last section without reopening it in the notebook.
    expect(appComponent).toContain("{ ...previous, notebook: undefined }");
    expect(appComponent).toContain("window.history.pushState(null, '', browserPageHash(target))");
    expect(appComponent).toContain('setBrowserNavigationRequest(target)');
    expect(appComponent).toContain('setRubric(profile.rubric)');
    expect(appComponent).toContain('setQuestion(profile.question)');
    expect(correctionFlowStylesheet).toContain('.assignments-card');
    expect(correctionFlowStylesheet).toContain('@media (max-width: 720px)');
  });

  it('provides a full-width searchable assignment library with responsive cards', () => {
    expect(appComponent).toContain('showAssignmentsHome');
    expect(appComponent).toContain('gradebookView ? Gradebook : AssignmentsHome');
    expect(appComponent).toContain('onBackToAssignments={() => { setShowAiSettings(false); setShowAssignmentsHome(true); }}');
    expect(correctionFlowStylesheet).toContain('.teacher-flow-shell.teacher-assignments-home');
    expect(correctionFlowStylesheet).toContain('.assignments-card-grid');
    expect(correctionFlowStylesheet).toContain('.assignments-filters');
    expect(correctionFlowStylesheet).toContain('@media(max-width:600px)');
  });

  it('keeps the selected assignment in the breadcrumb instead of a switcher', () => {
    expect(appComponent).toContain('assignmentTitle={assignmentTitle}');
    expect(appComponent).toContain('studentLabel={studentLabel}');
    expect(appComponent).toContain('<TeacherWorkspaceNavigation');
    expect(appComponent).not.toContain('showAssignmentPicker');
    expect(appComponent).not.toContain('CHANGER DE DEVOIR');
    expect(correctionFlowStylesheet).toContain('.teacher-breadcrumb-assignment');
    expect(correctionFlowStylesheet).toContain('.teacher-workspace-navigation');
    expect(correctionFlowStylesheet).toContain('.teacher-copy-rail');
    expect(correctionFlowStylesheet).toContain('@media (prefers-reduced-motion: reduce)');
  });

  it('gives the observability workspace charts, trace details and responsive privacy-first styling', () => {
    expect(observabilityComponent).toContain('Durée des dernières exécutions');
    expect(observabilityComponent).toContain('Vision vs Analyse');
    expect(observabilityComponent).toContain('EXPLORATEUR DE TRACES');
    expect(observabilityComponent).toContain('Requête & réponse');
    expect(observabilityComponent).toContain('Réponse brute du modèle');
    expect(observabilityStyles).toContain('.observability-kpis');
    expect(appComponent).toContain('toModelEvaluationObservabilityTraces(savedModelEvaluations)');
    expect(appComponent).toContain('records={observabilityRecords}');
    expect(observabilityComponent).toContain("trace.source === 'model-evaluation'");
    expect(observabilityComponent).toContain('Historique des corrections et évaluations');
    expect(observabilityStyles).toContain('.observability-activity-chart');
    expect(observabilityStyles).toContain('@media (max-width: 700px)');
    expect(observabilityStyles).toContain('@media (prefers-reduced-motion: reduce)');
  });

  it('routes every application dropdown through the shared design-system control', () => {
    expect(appComponent).not.toMatch(/<select\b/);
    expect(appComponent).toContain('<DesignSystemSelect id="assignment-education-level"');
    expect(appComponent).toContain('<DesignSystemSelect id="diagnostic-strategy"');
    expect(dropdownComponent).toContain("'design-system-select'");
    expect(stylesheet).toContain('.design-system-select {');
    expect(stylesheet).toContain('appearance: none;');
    expect(stylesheet).toContain('.design-system-select:focus-visible');
    expect(stylesheet).toContain('.design-system-select:disabled');
  });
  
  it('uses a shared wide workspace frame while preserving workflow-specific navigation', () => {
    expect(appComponent).toContain('evaluation-workspace-shell');
    expect(correctionFlowStylesheet).toContain('max-width: 1560px;');
    expect(correctionFlowStylesheet).toContain('grid-template-columns: minmax(240px, 264px) minmax(0, 1fr);');
    expect(correctionFlowStylesheet).toContain('.teacher-content-column {');
    expect(correctionFlowStylesheet).toContain('padding: 32px 0 0;');
    expect(stylesheet).toContain('.evaluation-workspace-shell {');
    expect(stylesheet).toContain('max-width: 1560px;');
    expect(stylesheet).toContain('.evaluation-workspace-shell .evaluation-page-header');
    expect(correctionFlowStylesheet).toContain('@media (max-width: 720px)');
    expect(stylesheet).toContain('@media (max-width: 720px)');
    expect(correctionFlowStylesheet).toContain('.teacher-workspace-tabs');
    expect(stylesheet).toContain('.evaluation-step-nav');
  });

});
