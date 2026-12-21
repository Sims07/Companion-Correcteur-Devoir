import { shellSource } from '../helpers/shellSource.ts';
import { describe, expect, it } from 'vitest';

describe('teacher correction strategy safeguard', () => {
  it('uses a dedicated teacher form and retains the expert editor in the Laboratory', () => {
    const app = shellSource();
    expect(app).toContain('<TeacherAiSettings');
    expect(app).not.toContain('<AiConfigurationFields prefix="ai"');
    expect(app).toContain('<AiConfigurationFields prefix="evaluation"');
  });
});
