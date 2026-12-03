import { expect, it, vi } from 'vitest';
import type { ExecutionProfile } from '../../src/ai-engine/api/profile.ts';
import { prepareOperationalActivation } from '../../src/correction/application/verifyOperationalActivation.ts';
import type { OperationalConfiguration } from '../../src/correction/domain/operationalConfiguration.ts';

const primary = { provider: 'lmstudio' as const, model: 'image-local', address: 'https://mini.local/v1/responses', token: 'privé' };
const configuration: OperationalConfiguration = { primary, adopted: [] };
const binding = { connectionId: 'primary', model: 'image-local' };
const profile: ExecutionProfile = { version: 1, validatedWorkload: 'diagram', validatedTransport: 'lmstudio-responses',
  strategy: 'hybrid-logprobs', scheduling: 'continuous', concurrency: 2, granularity: 'subcriterion',
  roles: { generation: binding, diagram: binding, decision: binding }, required: [], fallback: 'generate-on-abstention' };
const candidate = { revision: 'radar-local', profile };
const signal = () => new AbortController().signal;

it('checks the actual promoted model and probes LogProbs without a student image', async () => {
  const checkReady = vi.fn(async () => {});
  const probeVisualLogprobs = vi.fn(async () => ({ status: 'ambiguous' as const, sampled: 'present' as const, reason: 'alternatives observées',
    verdict: null, probabilities: { present: .4, absent: .3, partial: .2, undetermined: .1 }, unobservedMass: 0 }));
  const gateway = { checkReady, discoverCompatibleModels: async () => [{ name: 'image-local', vision: true }], probeVisualLogprobs };
  const result = await prepareOperationalActivation(gateway, async () => candidate, configuration, candidate.revision, {}, signal());
  expect(checkReady).toHaveBeenCalledWith(expect.objectContaining({ model: 'image-local', endpoint: primary.address }), expect.any(AbortSignal));
  expect(probeVisualLogprobs).toHaveBeenCalledWith(expect.objectContaining({ analysisModel: 'image-local', endpoint: primary.address }),
    [expect.objectContaining({ mimeType: 'image/png' })], expect.objectContaining({ key: 'verification-technique' }),
    expect.stringContaining('artificielle'), expect.any(AbortSignal));
  expect(result.next.assignments?.diagram?.[0]?.profile).toEqual(profile);
  expect(result.next.primary).toEqual(primary);
});

it('does not activate a missing or revoked model and does not issue inference during a failed metadata check', async () => {
  const checkReady = vi.fn(async () => {});
  const probeVisualLogprobs = vi.fn();
  const gateway = { checkReady, discoverCompatibleModels: async () => [], probeVisualLogprobs };
  await expect(prepareOperationalActivation(gateway, async () => candidate, configuration, candidate.revision, {}, signal())).rejects.toThrow(/absent/);
  expect(checkReady).not.toHaveBeenCalled();
  expect(probeVisualLogprobs).not.toHaveBeenCalled();
  expect(configuration.assignments).toBeUndefined();
  const nowRevoked = vi.fn().mockResolvedValueOnce(candidate).mockResolvedValueOnce(undefined);
  const supported = { checkReady, discoverCompatibleModels: async () => [{ name: 'image-local', vision: true }],
    probeVisualLogprobs: async () => ({ status: 'ambiguous' as const, verdict: null, sampled: 'present' as const,
      probabilities: { present: .4, absent: .3, partial: .2, undetermined: .1 }, reason: '', unobservedMass: 0 }) };
  await expect(prepareOperationalActivation(supported, nowRevoked, configuration, candidate.revision, {}, signal())).rejects.toThrow(/retirée pendant/);
  expect(configuration.assignments).toBeUndefined();
});
