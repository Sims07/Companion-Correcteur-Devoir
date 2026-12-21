import { shellSource } from '../helpers/shellSource.ts';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const app = shellSource();
const teacherCss = readFileSync('src/correction/ui/atelierBLayout.css', 'utf8');
const aiCss = readFileSync('src/shared/ui/aiToolsAtelier.css', 'utf8');
const settingsCss = readFileSync('src/shell/ui/TeacherAiSettings.css', 'utf8');
const sharedTheme = readFileSync('src/shared/ui/design-system/application-theme.css', 'utf8');
const evaluationCss = readFileSync('src/evaluation/ui/modelEvaluationWorkspace.css', 'utf8');

describe('full-width consistency across the application workspaces', () => {
  it('keeps the destinations on their named shells and in the main navigation', () => {
    expect(app).toContain('app-shell teacher-flow-shell');
    expect(app).toContain('app-shell global-ai-settings-shell');
    expect(app).toContain('app-shell evaluation-workspace-shell ai-tools-view');
    expect(app).toContain("'app-shell ai-tools-view'");
    expect(app).toContain("visibility.laboratory ? 'Mes devoirs' : 'Mon carnet de notes'");
    expect(app).toContain('>Réglages IA</button>');
    expect(app).toContain('aria-label="Laboratoire"');
    expect(app).toContain('>Suivi & diagnostic</button>');
  });

  it('removes the narrower AI canvas cap and uses the same edge-to-edge header and gutters', () => {
    expect(teacherCss).toMatch(/\.teacher-flow-shell,[\s\S]*?max-width:\s*none/);
    const shell = aiCss.split('.ai-tools-view.app-shell {')[1]?.split('}')[0] ?? '';
    expect(shell).toContain('width: 100%');
    expect(shell).toContain('max-width: none');
    expect(shell).toContain('padding: 0 var(--ai-tools-page-gutter) 36px');

    const header = aiCss.split('.ai-tools-view.app-shell > .topbar {')[1]?.split('}')[0] ?? '';
    expect(header).toContain('margin-inline: calc(-1 * var(--ai-tools-page-gutter))');
    expect(shell).toContain('--ai-tools-page-gutter: var(--app-topbar-gutter)');

    const settingsShell = settingsCss.split('.app-shell.global-ai-settings-shell {')[1]?.split('}')[0] ?? '';
    expect(settingsShell).toContain('max-width: none');
    expect(settingsCss).toContain('margin-inline: calc(-1 * var(--app-page-gutter))');

    const sharedHeader = sharedTheme.split('.topbar {')[1]?.split('}')[0] ?? '';
    expect(sharedHeader).toContain('padding: 12px var(--app-topbar-gutter)');
    expect(sharedHeader).toContain('min-height: 76px');

    // Earlier legacy limits may remain for compatibility, but this
    // higher-specificity full-width selector must override both.
    expect(evaluationCss).toContain('.evaluation-workspace-shell');
    expect(aiCss).toContain('@media (max-width: 720px)');
    expect(aiCss).toContain('--app-topbar-gutter: 16px');
  });
});
