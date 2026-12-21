import { describe, expect, it, vi } from 'vitest';
import { checkModelReady } from '../../../src/correction/adapters/ai/gradingProvider.ts';

describe('model readiness cancellation', () => {
  it('cancels the metadata probe without starting inference', async () => {
    const controller = new AbortController();
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
      controller.abort();
      init?.signal?.throwIfAborted();
      throw new Error('Expected cancellation');
    });
    await expect(checkModelReady({ endpoint: 'http://localhost:1234', apiCompatible: true, model: 'vision' },
      fetchImpl, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it('forwards AbortSignal to the OpenAI-compatible readiness probe', async () => {
    const controller = new AbortController();
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      expect(init?.signal).toBe(controller.signal);
      return new Response(JSON.stringify({ data: [{ id: 'qwen' }] }), { status: 200 });
    });
    await checkModelReady({ endpoint: 'http://localhost:1234/v1', apiCompatible: true,
      apiKey: 'test', model: 'qwen' }, fetchImpl as unknown as typeof fetch, controller.signal);
    expect(fetchImpl).toHaveBeenCalledOnce();
  });
});
