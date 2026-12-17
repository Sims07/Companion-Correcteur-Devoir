import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('../src/shell/ui/App.tsx', import.meta.url), 'utf8');

describe('teacher review finalization wiring', () => {
  it('validates the full, teacher-adjusted rubric before archiving or marking a batch copy completed', () => {
    const finalization = source.slice(
      source.indexOf('async function finalizeReview('),
      source.indexOf('async function ', source.indexOf('async function finalizeReview(') + 10),
    );
    const candidate = finalization.indexOf('const reviewToValidate = bulkEvidenceReview?.review ?? review');
    const validate = finalization.indexOf('validateReviewedCorrection(manualPart ? writtenRubric : rubric, reviewToValidate)');
    const reject = finalization.indexOf('if (!reviewValidation.valid)');
    const confirmation = finalization.indexOf('if (!acceptWithoutReview && (bulkEvidenceReview');
    const archived = finalization.indexOf('const archivedReview = acceptWithoutReview');
    const save = finalization.indexOf('await archiveService.saveCorrection(correction)');
    const markDone = finalization.indexOf('await backgroundService.markCompleted(');
    expect(candidate).toBeGreaterThan(-1);
    expect(validate).toBeGreaterThan(candidate);
    expect(reject).toBeGreaterThan(validate);
    expect(confirmation).toBeGreaterThan(reject);
    expect(archived).toBeGreaterThan(confirmation);
    expect(save).toBeGreaterThan(archived);
    expect(markDone).toBeGreaterThan(save);
    expect(finalization.slice(reject, confirmation)).toContain('setReviewMessage(reviewValidation.errors[0]');
    expect(finalization.slice(reject, confirmation)).toContain('return;');
    expect(finalization.slice(confirmation, archived)).toContain('setReviewOverride(');
    expect(finalization.slice(confirmation, archived)).toContain('return;');
    expect(finalization.slice(archived, save)).toContain('review: structuredClone(archivedReview)');
  });

  it('permits only teacher-defined negative malus ranges in the editor', () => {
    expect(source).toContain('min={Math.min(0, criterion?.maxPoints ?? 0)}');
    expect(source).toContain('max={Math.max(0, criterion?.maxPoints ?? 0)}');
    expect(source).toContain('step="0.01"');
  });
});
