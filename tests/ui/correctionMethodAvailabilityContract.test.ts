import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

describe('teacher correction strategy safeguard', () => {
  it('uses a dedicated teacher form and retains the expert editor in the Laboratory', () => {
    const app = readFileSync('src/shell/ui/App.tsx', 'utf8');
    expect(app).toContain('<TeacherAiSettings');
    expect(app).not.toContain('<AiConfigurationFields prefix="ai"');
    expect(app).toContain('<AiConfigurationFields prefix="evaluation"');
  });
});
