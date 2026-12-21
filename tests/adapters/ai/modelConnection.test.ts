import { describe, expect, it, vi } from 'vitest';
import { discoverCompatibleModels } from '../../../src/shared/adapters/ai/compatibleModelDiscovery.ts';
import { parseAiModelProfiles, defaultAiModelConfiguration, readInitialConfiguration } from '../../../src/shared/domain/aiModelProfiles.ts';

describe('retiring native connections', () => {
  it.each([false, undefined])('discards native and unversioned connection secrets (%s)', apiCompatible => {
    const retired = { ...defaultAiModelConfiguration, endpoint: 'http://local:11434', apiKey: 'private-key',
      analysisModel: 'old', visionModel: 'old', apiCompatible };
    expect(readInitialConfiguration(JSON.stringify(retired))).toEqual(defaultAiModelConfiguration);
    const profile = { id: 'old', name: 'old', updatedAt: '2026', mode: 'single', configuration: retired };
    const active = { ...profile, id: 'saved', configuration: { ...defaultAiModelConfiguration, apiKey: 'valid' } };
    expect(parseAiModelProfiles(JSON.stringify([profile, active]))).toMatchObject([{ id: 'saved', configuration: { apiKey: 'valid' } }]);
  });
  it('discovers LM Studio models without native tags or inference', async () => {
    const http = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ models: [{ type: 'llm', key: 'vision' }] }));
    expect(await discoverCompatibleModels(defaultAiModelConfiguration.endpoint, '', http)).toMatchObject([{ name: 'vision' }]);
    expect(http).toHaveBeenCalledExactlyOnceWith('http://localhost:1234/api/v1/models', expect.anything());
  });
  it('never retries a compatible catalogue as a native model server', async () => {
    const http = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 404 }));
    await discoverCompatibleModels('http://localhost:1234/v1/chat/completions', '', http);
    expect(http.mock.calls.every(([url]) => String(url).endsWith('/v1/models'))).toBe(true);
  });
});

it('rejects a retired execution snapshot before sending any request', async () => {
  const { createGradingProvider } = await import('../../../src/correction/adapters/ai/gradingProvider.ts');
  const http = vi.fn<typeof fetch>();
  expect(() => createGradingProvider({ endpoint: 'http://localhost:11434', model: 'old', apiCompatible: false }, http))
    .toThrow('Choisissez une connexion LM Studio');
  expect(http).not.toHaveBeenCalled();
});
