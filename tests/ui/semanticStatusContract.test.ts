import { shellSource } from '../helpers/shellSource.ts';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');

describe('semantic feedback and Atelier B consistency', () => {
  it('types profile messages by outcome, including storage failures', () => {
    const app = shellSource();
    expect(app).toContain("setAiModelProfileTone('success');");
    expect(app).toContain("setAiModelProfileTone('error');");
    expect(app).toContain("setAiModelProfileTone('warning');");
    expect(app).toContain("setAiModelProfileTone('info');");
    expect(app).toContain('<StatusNotice tone={aiModelProfileTone}>');
    expect(app).toContain('<StatusNotice tone={connectionTone}>');
    expect(app).not.toContain('className="evaluation-profile-message"');
  });

  it('shares dedicated success/info/warning/error tokens instead of the brand red', () => {
    const controls = read('src/shared/ui/design-system/controls.css');
    const tokens = read('src/shared/ui/design-system/tokens.css');
    for (const tone of ['success', 'info', 'warning', 'error']) {
      expect(controls).toContain(`.ds-status-notice--${tone}`);
    }
    expect(controls).toContain('--ds-status-accent: var(--ds-color-success)');
    expect(controls).toContain('--ds-status-accent: var(--ds-color-warning)');
    expect(controls).toContain('--ds-status-accent: var(--ds-color-danger)');
    expect(tokens).toContain('--ds-color-success-surface');
    expect(read('src/shared/ui/aiToolsAtelier.css')).not.toContain('.evaluation-profile-message');
  });

  it('overrides historical green configuration surfaces with semantic Atelier B tokens', () => {
    const layout = read('src/evaluation/ui/modelEvaluationWorkspace.css');
    expect(layout).toContain('.evaluation-workspace-shell .evaluation-thinking-option');
    expect(layout).toContain('accent-color: var(--ds-color-brand-700)');
    expect(layout).toContain('.evaluation-workspace-shell .evaluation-config-field .field-label');
    expect(layout).toContain('color: var(--ds-color-text-muted)');
    expect(layout).toContain('border-color: var(--ds-color-brand-600)');
  });
});
