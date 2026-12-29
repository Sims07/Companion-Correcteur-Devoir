import { shellSource } from './helpers/shellSource.ts';
import { describe, expect, it } from 'vitest';

const source = shellSource();

describe('teacher review finalization wiring', () => {
  it('permits only teacher-defined negative malus ranges in the editor', () => {
    expect(source).toContain('min={Math.min(0, criterion?.maxPoints ?? 0)}');
    expect(source).toContain('max={Math.max(0, criterion?.maxPoints ?? 0)}');
    expect(source).toContain('step="0.001"');
  });
});
