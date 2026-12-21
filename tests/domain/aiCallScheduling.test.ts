import { expect, it, vi } from 'vitest';
import { createAiWaveScheduler, type AiWave } from '../../src/shared/domain/aiCallScheduling.ts';
import { aiSchedulingPlan, summarizeAiScheduling } from '../../src/evaluation/domain/aiSchedulingCampaign.ts';
import { parseAiModelConfiguration } from '../../src/shared/domain/aiModelProfiles.ts';

function gate() {
  let open!: () => void;
  const waiting = new Promise<void>(resolve => { open = resolve; });
  return { open, waiting };
}

const scopes = [6, 6, 3, 4].flatMap((count, criterionPosition) =>
  Array.from({ length: count }, (_, subcriterionPosition) => ({
    criterionPosition, subcriterionPosition,
    criterionId: String(criterionPosition), subcriterionId: String(subcriterionPosition),
  })));

it('attend une réponse lente et remplit la vague suivante dans l’ordre du barème', async () => {
  const slow = gate();
  const batches: AiWave[] = [];
  const launched: number[] = [];
  const scheduler = createAiWaveScheduler(8, 8, undefined, wave => {
    if (wave.finishedAt !== undefined) batches.push(wave);
  }, 2);
  const completed = scheduler.run(scopes, async (index, call) => {
    await call({ kind: 'generation' }, async () => {
      launched.push(index);
      if (index === 0) await slow.waiting;
    });
    if (index === 1) await call({ kind: 'fallback' }, async () => {});
    if (index === 4) await call({ kind: 'zoom' }, async () => {});
    if (index === 6) await call({ kind: 'repair' }, async () => {});
  });
  await vi.waitFor(() => expect(launched).toEqual([0, 1, 2, 3, 4, 5, 6, 7]));
  expect(batches).toEqual([]);
  slow.open();
  await completed;
  const event = (call: AiWave['calls'][number]) => [call.scope?.criterionPosition, call.scope?.subcriterionPosition, call.kind];
  expect(batches.map(batch => batch.calls.length)).toEqual([8, 8, 6]);
  expect(batches[1]!.calls.map(event)).toEqual([
    [0, 1, 'fallback'], [0, 4, 'zoom'], [1, 0, 'repair'],
    [1, 2, 'generation'], [1, 3, 'generation'], [1, 4, 'generation'], [1, 5, 'generation'], [2, 0, 'generation'],
  ]);
  expect(batches[1]).toMatchObject({ continuations: 3, unusedSlots: 0 });
  expect(batches[2]).toMatchObject({ unusedSlots: 2 });
});

it.each([1, 8])('exécute les 19 unités une fois avec un plafond ×%i', async capacity => {
  const sizes: number[] = [];
  const launches: number[] = [];
  await createAiWaveScheduler(capacity, capacity, undefined, wave => {
    if (wave.finishedAt !== undefined) sizes.push(wave.calls.length);
  }).run(scopes, (index, call) => call({ kind: 'generation' }, async () => { launches.push(index); }));
  expect(sizes).toEqual(capacity === 1 ? Array(19).fill(1) : [8, 8, 3]);
  expect(launches).toEqual(scopes.map((_, index) => index));
});

it('attend le drainage des appels actifs après annulation', async () => {
  const abort = new AbortController();
  const slow = gate();
  const launched: number[] = [];
  const run = createAiWaveScheduler(2, 2, abort.signal).run(scopes, (index, call) =>
    call({ kind: 'generation' }, async () => {
      launched.push(index);
      if (index === 0) await slow.waiting;
    }));
  const outcome = vi.fn();
  const handled = run.catch(outcome);
  await vi.waitFor(() => expect(launched).toEqual([0, 1]));
  abort.abort();
  expect(outcome).not.toHaveBeenCalled();
  slow.open();
  await handled;
  expect(outcome).toHaveBeenCalledWith(expect.objectContaining({ name: 'AbortError' }));
  expect(launched).toEqual([0, 1]);
});

it('ordonne une reconstruction commune puis reprend les unités sans occuper un emplacement', async () => {
  const scheduler = createAiWaveScheduler(2, 2);
  let rebuild: Promise<void> | undefined;
  const order: string[] = [];
  await scheduler.run(scopes.slice(0, 3), async (index, call) => {
    try {
      await call({ kind: 'generation' }, async () => {
        order.push('initial ' + index);
        if (index < 2) throw new DOMException('Contexte périmé', 'TimeoutError');
      });
    } catch {
      rebuild ??= scheduler.control({ kind: 'parent' }, async () => { order.push('mère'); });
      await rebuild;
      await call({ kind: 'retry' }, async () => { order.push('reprise ' + index); });
    }
  });
  expect(order).toEqual(['initial 0', 'initial 1', 'mère', 'reprise 0', 'reprise 1', 'initial 2']);
});

it('alterne les modes et calcule les statistiques des essais valides', () => {
  const plan = aiSchedulingPlan(['A', 'B'], [4], ['continuous', 'synchronized-waves'], 2);
  expect(plan.map(job => job.mode)).toEqual([
    'continuous', 'synchronized-waves', 'synchronized-waves', 'continuous',
    'synchronized-waves', 'continuous', 'continuous', 'synchronized-waves',
  ]);
  const rows = plan.map((job, index) => ({ ...job, sample: {
    durationMs: (index + 1) * 100, exact: 16, errors: index === 1 ? ['Temps dépassé'] : [],
    scheduling: { absoluteDeviation: 1.5, cancelled: false, incomplete: index === 1 },
  } }));
  expect(summarizeAiScheduling(plan, rows)).toEqual([
    expect.objectContaining({ mode: 'continuous', valid: 4, medianMs: 500, exact: 16 }),
    expect.objectContaining({ mode: 'synchronized-waves', valid: 3, medianMs: 500, incomplete: 1, failures: 1 }),
  ]);
});

it('importe les préférences et préserve le comportement des anciens profils', () => {
  expect(parseAiModelConfiguration(JSON.stringify({ endpoint: 'http://localhost:11434' })).callScheduling).toBeUndefined();
  expect(parseAiModelConfiguration(JSON.stringify({ endpoint: 'http://localhost:1234/api/v1/chat', apiCompatible: true,  callScheduling: 'synchronized-waves', sharedResponsesCorrection: true })))
    .toMatchObject({ callScheduling: 'synchronized-waves', sharedResponsesCorrection: true });
  expect(parseAiModelConfiguration(JSON.stringify({ endpoint: 'http://localhost:1234/api/v1/chat', apiCompatible: true,  callScheduling: 'invalid' })).callScheduling).toBeUndefined();
});
