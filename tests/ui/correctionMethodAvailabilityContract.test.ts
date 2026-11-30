import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

describe('teacher correction strategy safeguard', () => {
  it('keeps generative mode visible and offers explicit decision selection after connecting the engine', () => {
    const app = readFileSync('src/shell/ui/App.tsx', 'utf8');
    const fields = readFileSync('src/shared/ui/components/aiConfigurationPresentation.ts', 'utf8');
    expect(app).toContain('<AiConfigurationFields prefix="ai"');
    expect(app).toContain('<AiConfigurationFields prefix="evaluation"');
    expect(fields).toContain('Générative');
    expect(fields).toContain('Décisionnelle sur texte');
    expect(app).toContain('correctionMethod, ...((interfaceMode');
    expect(app).toContain("profile.configuration.correctionMethod === 'decision' ? 'décisionnelle' : 'classique'");
  });
});
