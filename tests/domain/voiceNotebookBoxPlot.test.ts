import { describe, expect, it } from 'vitest';
import { readNotebookBoxPlot } from '../../src/correction/domain/voiceNotebookResults.ts';

const result = (totals: (number | null)[], max = 20) => ({
  max, rows: totals.map((total, i) => ({ id: String(i), label: `Copie fictive ${i}`, answered: total === null ? 0 : 1, total })),
});

describe('boîte à moustaches des résultats', () => {
  it('uses the sorted completed scores only, with observed extrema and nearest-rank quartiles', () => {
    const source = result([20, 7, null, 0, 12, 4]);
    expect(readNotebookBoxPlot(source)).toEqual({ minimum: 0, lowerQuartile: 4, median: 7, upperQuartile: 12, maximum: 20 });
    expect(source.rows[0].total).toBe(20);
  });

  it('averages the two central grades and preserves the fractional median', () => {
    expect(readNotebookBoxPlot(result([0, 8.01, 1, 0.01], 9)))
      .toEqual({ minimum: 0, lowerQuartile: 0, median: 0.505, upperQuartile: 1, maximum: 8.01 });
  });

  it('does not draw a distribution for fewer than two results or an empty scale', () => {
    expect(readNotebookBoxPlot(result([null]))).toBeNull();
    expect(readNotebookBoxPlot(result([12, null]))).toBeNull();
    expect(readNotebookBoxPlot(result([0, 0], 0))).toBeNull();
    expect(readNotebookBoxPlot(result([4, 4, null]))).toEqual({ minimum: 4, lowerQuartile: 4, median: 4, upperQuartile: 4, maximum: 4 });
  });
});
