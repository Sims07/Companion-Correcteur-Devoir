import { expect, it } from 'vitest';
import { runInspectionWorkers } from '../../src/shared/domain/inspectionWorkers.ts';

const tick = () => new Promise<void>(resolve => setTimeout(resolve, 1));

it('drains eight primary workers before opening two inspection slots', async () => {
  let started = 0, primary = 0, secondary = 0, primaryPeak = 0, secondaryPeak = 0;
  await runInspectionWorkers(12, 8, 2, undefined, async (index, inspect) => {
    started++;
    primaryPeak = Math.max(primaryPeak, ++primary);
    await tick();
    primary--;
    if (index % 2 === 0) return;
    await inspect();
    expect(started).toBe(12);
    expect(primary).toBe(0);
    secondaryPeak = Math.max(secondaryPeak, ++secondary);
    await inspect();
    await tick();
    secondary--;
  });
  expect([primaryPeak, secondaryPeak]).toEqual([8, 2]);
});

it('releases suspended work after cancellation', async () => {
  const controller = new AbortController();
  let completed = 0;
  await expect(runInspectionWorkers(5, 1, 1, controller.signal, async (index, inspect) => {
    try {
      if (index === 2) controller.abort();
      else await inspect();
    } finally { completed++; }
  })).rejects.toThrow();
  expect(completed).toBe(3);
});
