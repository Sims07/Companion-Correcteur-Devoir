import { describe, expect, it } from 'vitest';
import { readNotebookDistribution } from '../../src/correction/domain/voiceNotebookResults.ts';

const rows = (totals: (number | null)[]) => totals.map((total, index) => ({
  id: String(index), label: `Copie fictive ${index}`, answered: total === null ? 0 : 1, total,
}));

describe('répartition en quatre tranches fixes', () => {
  it('counts exact thresholds in the next band, keeps zero and includes the perfect score', () => {
    const distribution = readNotebookDistribution({
      max: 20, rows: rows([0, 4.99, 5, 9.99, 10, 14.99, 15, 20, null]),
    });
    expect(distribution).toEqual([
      { from: 0, to: 5, count: 2, includesUpperBound: false },
      { from: 5, to: 10, count: 2, includesUpperBound: false },
      { from: 10, to: 15, count: 2, includesUpperBound: false },
      { from: 15, to: 20, count: 2, includesUpperBound: true },
    ]);
  });

  it('uses the adjusted rubric and does not divide the students into equal groups', () => {
    const distribution = readNotebookDistribution({ max: 11, rows: rows([5.49, 5.5, 6, 6.56, 8.25]) });
    expect(distribution.map(band => band.from)).toEqual([0, 2.75, 5.5, 8.25]);
    expect(distribution.map(band => band.count)).toEqual([0, 1, 3, 1]);
  });

  it('keeps exact boundaries on a decimal rubric and handles an empty or zero scale', () => {
    const distribution = readNotebookDistribution({ max: 10.01, rows: rows([2.50, 2.51, 10.01]) });
    expect(distribution[0].to).toBe(2.5025);
    expect(distribution.map(band => band.count)).toEqual([1, 1, 0, 1]);
    expect(readNotebookDistribution({ max: 20, rows: [] }).every(band => band.count === 0)).toBe(true);
    expect(readNotebookDistribution({ max: 0, rows: rows([0, null]) })).toEqual([]);
  });
});
