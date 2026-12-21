import { describe, expect, it, vi } from 'vitest';
import { createGradingProvider } from '../src/correction/adapters/ai/gradingProvider.ts';

describe('correction method compatibility at the HTTP boundary', () => {
  it('refuses an empty decision rubric before any network request', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const provider = createGradingProvider({
      endpoint: 'http://localhost:1234/v1/responses', apiCompatible: true,
      visionModel: 'qwen3.5:4b',
      analysisModel: 'qwen3.5:4b',
      correctionMethod: 'decision',
    }, fetchMock);
    await expect(provider.generate({
      question: 'Expliquez la mitose',
      rubric: JSON.stringify({ title: 'Test', criteria: [] }),
      transcription: '[ page 1 ] La mitose produit deux cellules.',
    })).rejects.toThrow(/barème structuré/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
