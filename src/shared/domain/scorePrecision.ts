/**
 * Grade values in the teacher workflow use at most three decimal places.
 * Aggregate integer thousandths so IEEE-754 residue never reaches the UI/archive.
 */
const SCORE_SCALE = 1000;

export function normalizeGradeScore(value: number): number {
  if (!Number.isFinite(value)) return value;
  const magnitude = Math.abs(value);
  const roundedThousandths = Math.round((magnitude + Number.EPSILON * Math.max(1, magnitude)) * SCORE_SCALE);
  return Math.sign(value) * roundedThousandths / SCORE_SCALE;
}

/** Adds grade values as integer thousandths instead of accumulating floats. */
export function sumGradeScores(values: readonly number[]): number {
  const totalThousandths = values.reduce((total, value) => {
    if (!Number.isFinite(value)) return total;
    return total + Math.round(normalizeGradeScore(value) * SCORE_SCALE);
  }, 0);
  return totalThousandths / SCORE_SCALE;
}
