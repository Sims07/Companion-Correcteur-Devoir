import { shellSource } from '../helpers/shellSource.ts';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('Model evaluation workspace layout contract', () => {
  const main = readFileSync('src/main.tsx', 'utf8');
  const legacy = readFileSync('src/shared/ui/styles.css', 'utf8');
  const layout = readFileSync('src/evaluation/ui/modelEvaluationWorkspace.css', 'utf8');
  const app = shellSource();

  it('loads one dedicated layout after legacy styles and removes the floating sidebar', () => {
    expect(main).toContain("import './evaluation/ui/modelEvaluationWorkspace.css';");
    expect(main.indexOf("import './evaluation/ui/modelEvaluationWorkspace.css';"))
      .toBeGreaterThan(main.indexOf("import './shared/ui/aiToolsAtelier.css';"));
    expect(legacy).not.toMatch(/\.evaluation-step-nav\s*\{float:left/);
    expect(legacy).not.toMatch(/\.evaluation-config-workspace,\.evaluation-results-workspace\s*\{margin-left:248px/);
    expect(layout).toContain('.evaluation-workspace-shell .evaluation-step-nav');
    expect(layout).toContain('float: none');
    expect(layout).toContain('grid-template-columns: repeat(4, minmax(0, 1fr))');
    expect(layout).toContain('.evaluation-workspace-shell .diagnostic-content-column > *');
    expect(layout).toContain('grid-template-columns: minmax(0, 1fr)');
  });

  it('places the experiment launch after the rubric and source copy and keeps analysis-only free of image upload', () => {
    expect(app).not.toContain('evaluation-sidebar-label');
    const composition = readFileSync('src/shell/ui/App.tsx', 'utf8');
    const rubric = composition.indexOf('<RubricWorkspace');
    const copy = composition.indexOf('<CopyIntakeWorkspace');
    const launch = composition.indexOf('<RadarWorkspace');
    const results = composition.indexOf('<EvaluationResults');
    expect(app).toContain('id="evaluation-results"');
    expect(app).toContain('className="evaluation-launch-panel"');
    expect(app).toContain("id={interfaceMode === 'diagnostic' ? 'evaluation-copy'");
    expect(app).toContain("id={interfaceMode === 'diagnostic' ? 'evaluation-rubric'");
    expect(rubric).toBeGreaterThan(0);
    expect(copy).toBeGreaterThan(rubric);
    expect(launch).toBeGreaterThan(copy);
    expect(results).toBeGreaterThan(launch);
    expect(app).toContain("evaluationWorkspaceStep === 'configuration' && evaluationStageMode !== 'analysis'");
    expect(app).toContain('aria-label="Lancer l’expérience"');
  });

  it('opens results before the history write and offers a retry if IndexedDB fails', () => {
    const finished = app.indexOf('setModelEvaluationResults(results);');
    const navigation = app.indexOf("if (results.length > 0 && !options) setEvaluationWorkspaceStep('results');", finished);
    const persistence = app.indexOf('await persistModelEvaluationRecord(savedRecord);', finished);
    expect(finished).toBeGreaterThan(0);
    expect(navigation).toBeGreaterThan(finished);
    expect(persistence).toBeGreaterThan(navigation);
    expect(app).toContain('Réessayer la sauvegarde');
    expect(app).toContain("evaluationArchiveStatus === 'failed'");
    expect(app).not.toContain('Les résultats sont disponibles dans cette session, mais leur sauvegarde dans l’historique local a échoué.');
  });

  it('overrides the remaining green evaluation surfaces with palette B tokens', () => {
    expect(layout).toContain('.evaluation-run-actions:not(.evaluation-config-launch)');
    expect(layout).toContain('.evaluation-progress-counter');
    expect(layout).toContain('.evaluation-configuration-step.is-complete');
    expect(layout).toContain('.evaluation-archive-feedback');
    expect(layout).toContain('var(--ds-color-brand-700)');
    expect(layout).toContain('var(--ds-color-success-surface)');
  });

  it('distinguishes running evaluation stages from brand selection, failures and completed work', () => {
    const tokens = readFileSync('src/shared/ui/design-system/tokens.css', 'utf8');
    expect(tokens).toContain('--ds-color-progress:');
    expect(tokens).toContain('--ds-color-progress-surface:');
    expect(tokens).toContain('--ds-color-progress-border:');

    const activeNavigation = layout.split('.evaluation-step-nav button.is-active,')[1]?.split('.evaluation-step-nav button:is(')[0] ?? '';
    const activeProfile = layout.split('.evaluation-configuration-step.is-active {')[1]?.split('}')[0] ?? '';
    expect(activeNavigation).toContain('var(--ds-color-progress-border)');
    expect(activeNavigation).not.toContain('var(--ds-color-brand-700)');
    expect(activeProfile).toContain('var(--ds-color-progress-surface)');
    expect(activeProfile).not.toContain('var(--ds-color-danger)');
    expect(layout).toContain('.evaluation-progress-track > span { background: var(--ds-color-progress); }');
    expect(layout).toContain('.evaluation-active-pill::before');
    expect(layout).toContain('.evaluation-phase-panel strong { color: var(--ds-color-progress); }');
    expect(layout).toContain('.primary-button.is-running:disabled');
    expect(layout).toContain('.evaluation-configuration-step.has-failed {');
    expect(layout).toContain('var(--ds-color-danger-surface)');
    expect(layout).toContain('.evaluation-configuration-step.is-complete .evaluation-configuration-step-index');
    expect(app).toContain("className={busy ? 'primary-button is-running' : 'primary-button'}");
    expect(layout).toContain('.evaluation-active-pill::before { animation: none; }');
  });

  it('styles evaluation archive outcomes by actual meaning, not the terracotta brand', () => {
    const archiveBase = layout.split('.evaluation-archive-feedback {')[1]?.split('}')[0] ?? '';
    expect(archiveBase).not.toContain('var(--ds-color-brand-700)');
    for (const [state, token] of [
      ['saving', '--ds-color-progress'],
      ['saved', '--ds-color-success'],
      ['without-images', '--ds-color-warning'],
      ['failed', '--ds-color-danger'],
    ]) {
      expect(layout).toContain(`.evaluation-archive-feedback.is-${state} { border-left-color: var(${token}); }`);
    }
  });

  it('uses shared design tokens and defines tablet, mobile and reduced-motion behavior', () => {
    expect(layout).toContain('var(--ds-color-surface)');
    expect(layout).toContain('var(--ds-color-border)');
    expect(layout).toContain('var(--ds-color-brand-700)');
    expect(layout).toContain('@media (max-width: 1050px)');
    expect(layout).toContain('@media (max-width: 760px)');
    expect(layout).toContain('@media (max-width: 520px)');
    expect(layout).toContain('prefers-reduced-motion: reduce');
  });
});
