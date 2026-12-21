import { completionServer, readCompletionRequest } from '../../helpers/completionServer.ts';
import { describe, expect, it, vi } from 'vitest';
import { createGradingProvider } from '../../../src/correction/adapters/ai/gradingProvider.ts';
import type { GradingRequest, GradingModelSettings } from '../../../src/correction/ports/aiProvider.ts';

const request: GradingRequest = {
  question: 'Explique la photosynthèse.',
  rubric: JSON.stringify({ title: 'Biologie', criteria: [{ id: 'science', title: 'Exactitude', maxPoints: 5, description: '' }] }),
  transcription: 'La plante utilise la lumière.',
};

function opinion(points: number, evidence: string) {
  return JSON.stringify({ summary: 'Avis', criteria: [
    { criterionId: 'science', points, rationale: 'Barème appliqué', evidence, confidence: 'high' },
  ], questionsForTeacher: [], finalScore: points });
}
const verdict = JSON.stringify({ decisions: [{ criterionId: 'science', selected: 'avis2', reason: 'Preuve suffisante' }] });

function streamResponse(content: string, usage: Partial<{
  prompt_eval_count: number;
  eval_count: number;
  total_duration: number;
  load_duration: number;
  prompt_eval_duration: number;
  eval_duration: number;
  usage: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  done_reason: string;
}> = {}): Response {
  return new Response(JSON.stringify({ message: { content }, done: true, ...usage }) + '\n', {
    status: 200,
    headers: { 'Content-Type': 'application/x-ndjson' },
  });
}

describe('Ollama diagnostic multi-model strategy', () => {
  const settings: GradingModelSettings = {
    endpoint: 'http://localhost:11434',
    visionModel: 'vision-model',
    analysisModel: 'model-one',
    secondAnalysisModel: 'model-two',
    arbitratorModel: 'arbiter-model',
    diagnosticStrategy: 'arbitrate',
  };

  it('runs two independent analyses then sends both results to the arbitrator', async () => {
    const bodies: Array<{ model: string; messages: Array<{ content: string }> }> = [];
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = readCompletionRequest(String(init?.body)) as { model: string; messages: Array<{ content: string }> };
      bodies.push(body);
      const answer = body.model === 'model-one' ? opinion(1, 'avis un')
        : body.model === 'model-two' ? opinion(4, 'avis deux') : verdict;
      return streamResponse(answer);
    });
    const events: Array<{ kind: string; model: string; raw: string; elapsedMs: number }> = [];
    const provider = createGradingProvider(settings, completionServer(fetchMock as typeof fetch));

    const result = await provider.generate(request, undefined, undefined, undefined, (event) => events.push(event));

    expect(JSON.parse(result).finalScore).toBe(4);
    expect(bodies.map((body) => body.model)).toEqual(['model-one', 'model-two', 'arbiter-model']);
    expect(bodies[2].messages[0].content).toContain('avis un');
    expect(bodies[2].messages[0].content).toContain('avis deux');
    expect(events.map((event) => event.kind)).toEqual(['model', 'model', 'arbitrator']);
    expect(events.every((event) => event.elapsedMs >= 0)).toBe(true);
  });

  it('returns the first proposal in comparison-only mode and does not call an arbitrator', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = readCompletionRequest(String(init?.body)) as { model: string };
      return streamResponse(body.model === 'model-one' ? opinion(2, 'avis un') : opinion(2, 'avis deux'));
    });
    const events: Array<{ kind: string; model: string }> = [];
    const provider = createGradingProvider({ ...settings, diagnosticStrategy: 'compare' }, completionServer(fetchMock as typeof fetch));

    const result = await provider.generate(request, undefined, undefined, undefined, (event) => events.push(event));

    expect(result).toContain('avis un');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(events.map((event) => event.model)).toEqual(['model-one', 'model-two']);
  });

  it('reruns only arbitration from saved outputs without calling either analysis model', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = readCompletionRequest(String(init?.body)) as { model: string; messages: Array<{ content: string }> };
      expect(body.model).toBe('arbiter-model');
      expect(body.messages[0].content).toContain('avis initial un');
      expect(body.messages[0].content).toContain('avis initial deux');
      return streamResponse(verdict);
    });
    const events: Array<{ kind: string; model: string }> = [];
    const provider = createGradingProvider({
      ...settings,
      diagnosticStrategy: 'arbitrate-only',
      diagnosticFirstResult: opinion(1, 'avis initial un'),
      diagnosticSecondResult: opinion(4, 'avis initial deux'),
    }, completionServer(fetchMock as typeof fetch));

    const result = await provider.generate(request, undefined, undefined, undefined, (event) => events.push(event));

    expect(JSON.parse(result).finalScore).toBe(4);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(events).toEqual([expect.objectContaining({ kind: 'arbitrator', model: 'arbiter-model' })]);
  });

  it('captures prompt/output token counts and Ollama timing metadata for a model request', async () => {
    const fetchMock = vi.fn(async () => streamResponse(opinion(2, 'ok'), {
      prompt_eval_count: 123,
      eval_count: 45,
      total_duration: 2_600_000_000,
      load_duration: 100_000_000,
      prompt_eval_duration: 500_000_000,
      eval_duration: 2_000_000_000,
    }));
    const events: Array<{ kind: string; model: string; promptTokens?: number; generatedTokens?: number; totalTokens?: number; generationMs?: number; loadMs?: number; promptEvaluationMs?: number; tokensPerSecond?: number; promptId?: string; promptVersion?: number }> = [];
    const provider = createGradingProvider({ ...settings, diagnosticStrategy: 'single' }, completionServer(fetchMock as typeof fetch));

    await provider.generate(request, undefined, undefined, undefined, (event) => events.push(event));

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      kind: 'model',
      stage: 'analysis',
      model: 'model-one',
      promptId: 'grading.full',
      promptVersion: 1,
      promptTokens: 123,
      generatedTokens: 45,
      totalTokens: 168,
    });
  });

  it('captures usage metadata emitted separately from the final stream event', async () => {
    const fetchMock = vi.fn(async () => new Response([
      JSON.stringify({ message: { content: opinion(2, 'ok') } }),
      JSON.stringify({ usage: { prompt_tokens: 321, completion_tokens: 67, total_tokens: 388 } }),
      JSON.stringify({ done: true }),
    ].join('\n') + '\n', {
      status: 200,
      headers: { 'Content-Type': 'application/x-ndjson' },
    }));
    const events: Array<{ promptTokens?: number; generatedTokens?: number; totalTokens?: number }> = [];
    const provider = createGradingProvider({ ...settings, diagnosticStrategy: 'single' }, completionServer(fetchMock as typeof fetch));

    await provider.generate(request, undefined, undefined, undefined, (event) => events.push(event));

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ promptTokens: 321, generatedTokens: 67, totalTokens: 388 });
  });

  it('records each local vision request separately without persisting the transcription as raw output', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = readCompletionRequest(String(init?.body)) as { model: string };
      return streamResponse(body.model === 'vision-model' ? 'Transcription locale' : opinion(2, 'ok'), {
        prompt_eval_count: 20,
        eval_count: 10,
        eval_duration: 1_000_000_000,
        prompt_eval_duration: 200_000_000,
        load_duration: 50_000_000,
      });
    });
    const events: Array<{ kind: string; stage?: string; model: string; raw: string; totalTokens?: number }> = [];
    const provider = createGradingProvider({ ...settings, diagnosticStrategy: 'single' }, completionServer(fetchMock as typeof fetch));

    await provider.generate({
      ...request,
      transcription: undefined,
      images: [{ base64: 'c2FtcGxl', mimeType: 'image/jpeg', fileName: 'page-1.jpg' }],
    }, undefined, undefined, undefined, (event) => events.push(event));

    expect(events.map((event) => [event.kind, event.stage, event.model])).toEqual([
      ['vision', 'reading', 'vision-model'],
      ['model', 'analysis', 'model-one'],
    ]);
    expect(events[0].raw).toBe('');
    expect(events.every((event) => event.totalTokens === 30)).toBe(true);
  });

  it('records Ollama termination reason, thinking presence and requested generation budgets', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({
      message: { content: opinion(2, 'ok'), thinking: 'raisonnement séparé' },
      done: true, done_reason: 'stop', prompt_eval_count: 1500, eval_count: 80,
    }) + '\n', { status: 200, headers: { 'Content-Type': 'application/x-ndjson' } }));
    const events: Array<{ doneReason?: string; thinkingPresent?: boolean; contextTokens?: number; generationTokenLimit?: number }> = [];
    const provider = createGradingProvider({ ...settings, diagnosticStrategy: 'single' }, completionServer(fetchMock as typeof fetch));
    await expect(provider.generate(request, undefined, undefined, undefined, (event) => events.push(event))).resolves.toContain('ok');
    const body = readCompletionRequest(String(fetchMock.mock.calls[0][1]?.body)) as { options: { num_ctx: number; num_predict: number } };
    expect(body.options).toEqual({ num_predict: 2048 });
    expect(events[0]).toMatchObject({ doneReason: 'stop', thinkingPresent: true, contextTokens: 8192, generationTokenLimit: 2048 });
  });

  it('rejects a truncated response when Ollama reports done_reason=length and keeps its diagnostics', async () => {
    const fetchMock = vi.fn(async () => streamResponse('{"summary":"incomplete"', { done_reason: 'length', prompt_eval_count: 7900, eval_count: 2048 }));
    const events: Array<{ doneReason?: string; raw: string }> = [];
    const provider = createGradingProvider({ ...settings, diagnosticStrategy: 'single' }, completionServer(fetchMock as typeof fetch));
    await expect(provider.generate(request, undefined, undefined, undefined, (event) => events.push(event)))
      .rejects.toThrow(/tronquée.*réparation/);
    expect(events).toHaveLength(2);
    for (const event of events) expect(event).toMatchObject({ doneReason: 'length', raw: '{"summary":"incomplete"' });
  });

  it('distinguishes a thinking-only response from a normal empty response', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({
      message: { content: '', thinking: 'raisonnement sans réponse finale' }, done: true, done_reason: 'stop',
    }) + '\n', { status: 200, headers: { 'Content-Type': 'application/x-ndjson' } }));
    const events: Array<{ thinkingPresent?: boolean; doneReason?: string; contextTokens?: number }> = [];
    const provider = createGradingProvider({ ...settings, diagnosticStrategy: 'single' }, completionServer(fetchMock as typeof fetch));
    await expect(provider.generate(request, undefined, undefined, undefined, (event) => events.push(event)))
      .rejects.toThrow(/raisonnement interne mais aucune réponse finale/);
    expect(events[0]).toMatchObject({ thinkingPresent: true, doneReason: 'stop', contextTokens: 8192 });
  });

  it('uses a smaller context window for vision requests than for analysis', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => streamResponse('Transcription'));
    const provider = createGradingProvider({ ...settings, diagnosticStrategy: 'single' }, completionServer(fetchMock as typeof fetch));
    await provider.generate({ ...request, transcription: undefined, images: [{ base64: 'aGVsbG8=', mimeType: 'image/png' }], visionOnly: true });
    const body = readCompletionRequest(String(fetchMock.mock.calls[0][1]?.body)) as { options: { num_ctx: number; num_predict: number } };
    expect(body.options).toMatchObject({ num_predict: 2048 });
  });

  it('rejects using the same model twice so the comparison stays independent', async () => {
    const provider = createGradingProvider({ ...settings, secondAnalysisModel: 'model-one' }, completionServer(vi.fn() as unknown as typeof fetch));
    await expect(provider.generate(request)).rejects.toThrow('Choisissez deux modèles d’analyse distincts');
  });
});
