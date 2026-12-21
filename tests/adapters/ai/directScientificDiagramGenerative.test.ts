import { completionServer, readCompletionRequest } from '../../helpers/completionServer.ts';
import { describe, expect, it, vi } from 'vitest';
import { createGradingProvider } from '../../../src/correction/adapters/ai/gradingProvider.ts';
import { titleHorizontalResponse } from '../../fixtures/directDiagramResponse.ts';

const grade = JSON.stringify({ summary: 'Schéma examiné', criteria: [], questionsForTeacher: [], finalScore: 0 });
const request = {
  question: 'Évaluer le schéma biologique original',
  rubric: JSON.stringify({ title: 'Dessin scientifique', criteria: [] }),
  images: [{ mimeType: 'image/png', base64: 'aW1hZ2U=', fileName: 'mitose.png' }],
  directGenerativeVision: true,
};

describe('vision + analyse générative directe (laboratoire scientifique)', () => {
  it('fait un seul appel multimodal sur le modèle analyse, sans transcription ni appel OCR Ollama', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(
      JSON.stringify({ message: { content: grade } }) + '\n' + JSON.stringify({ done: true, done_reason: 'stop' }) + '\n',
      { status: 200, headers: { 'Content-Type': 'application/x-ndjson' } },
    ));
    const onStage = vi.fn();
    const raw = await createGradingProvider({
      endpoint: 'http://localhost:11434', visionModel: 'glm-ocr:4b', analysisModel: 'qwen3.5:9b',
      correctionMethod: 'generative',
    }, completionServer(fetchMock as unknown as typeof fetch)).generate(request, undefined, onStage);
    expect(JSON.parse(raw)).toMatchObject({ finalScore: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toContain('/v1/chat/completions');
    const body = readCompletionRequest(String(init?.body));
    expect(body.model).toBe('qwen3.5:9b');
    expect(body.messages[0].images).toEqual(['aW1hZ2U=']);
    expect(body.messages[0].content).toContain('Évaluer le schéma');
    expect(onStage).toHaveBeenCalledWith('grading');
    expect(onStage).not.toHaveBeenCalledWith('reading');
  });

  it('envoie explicitement think=true sur Qwen 4B et ne confond pas la trace avec la réponse finale', async () => {
    const scientificRequest = { ...request, rubric: JSON.stringify({
      title: 'Dessin scientifique', criteria: [{
        id: 'legends', title: 'Légendes', maxPoints: 0.68,
        subcriteria: [{ id: 'arrows', title: 'Flèches correctes', maxPoints: 0.68 }],
      }],
    }) };
    const answer = JSON.stringify({ criteria: { legends: {
      evidence: 'Mauvaise correspondance', confidence: 'high', questionForTeacher: '',
      subcriteria: { arrows: { points: 0, evidence: 'Flèche erronée' } },
    } } });
    const calls: Array<{ think: boolean; options: { num_predict: number } }> = [];
    const diagnostics: import('../../../src/correction/ports/aiProvider.ts').DiagnosticModelResult[] = [];
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = readCompletionRequest(String(init?.body));
      calls.push(body);
      const chunks = [
        { message: { thinking: 'PRIVATE_INTERNAL_REASONING' } },
        { message: { content: answer } },
        { done: true, done_reason: 'stop', eval_count: 120, eval_duration: 1200000000 },
      ];
      return new Response(chunks.map((event) => JSON.stringify(event)).join('\n') + '\n',
        { status: 200, headers: { 'Content-Type': 'application/x-ndjson' } });
    });
    const raw = await createGradingProvider({
      endpoint: 'http://localhost:11434', visionModel: '', analysisModel: 'qwen3.5:4b',
      correctionMethod: 'generative', thinking: true,
    }, completionServer(fetchMock as unknown as typeof fetch)).generate(scientificRequest,
      undefined, undefined, undefined, (diagnostic) => diagnostics.push(diagnostic));
    expect(JSON.parse(raw).criteria[0].subcriteria[0]).toMatchObject({ points: 0 });
    expect(raw).not.toContain('PRIVATE_INTERNAL_REASONING');
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ think: 'medium', options: { num_predict: 4096 } });
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      thinkingPresent: true, generatedTokens: 120,
      requestMetadata: { think: true, options: { generationTokenLimit: 4096 } },
    });
    expect(diagnostics[0]?.raw).not.toContain('PRIVATE_INTERNAL_REASONING');
  });

  it.each([0, 1])('envoie explicitement T%s seulement si le profil le demande', async temperature => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(
      JSON.stringify({ message: { content: grade } }) + '\n' + JSON.stringify({ done: true, done_reason: 'stop' }) + '\n',
      { status: 200, headers: { 'Content-Type': 'application/x-ndjson' } },
    ));
    const diagnostics: import('../../../src/correction/ports/aiProvider.ts').DiagnosticModelResult[] = [];
    await createGradingProvider({
      endpoint: 'http://localhost:11434', analysisModel: 'gemma:26b',
      correctionMethod: 'generative', analysisTemperature: temperature,
      analysisTopP: 0.95, analysisTopK: 64,
    }, completionServer(fetchMock as unknown as typeof fetch)).generate(request, undefined, undefined, undefined,
      result => diagnostics.push(result));
    const body = readCompletionRequest(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body.options).toMatchObject({ temperature, top_p: 0.95 });
    expect(diagnostics[0]?.requestMetadata?.options).toMatchObject({ temperature, topP: 0.95 });
    expect(diagnostics[0]?.requestPayload).toContain('"temperature": ' + temperature);
  });

  it('n’impose pas T0 sur une vraie correction directe avec critère et schéma JSON', async () => {
    const scientificRequest = { ...request, rubric: JSON.stringify({
      title: 'Dessin scientifique', criteria: [{
        id: 'legends', title: 'Légendes', maxPoints: 0.68,
        subcriteria: [{ id: 'arrows', title: 'Correspondance correcte', maxPoints: 0.68 }],
      }],
    }) };
    const answer = JSON.stringify({ criteria: { legends: {
      evidence: 'Correspondance visible', confidence: 'high', questionForTeacher: '',
      subcriteria: { arrows: { points: 0.68, evidence: 'Ligne vers la bonne structure' } },
    } } });
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response(
      JSON.stringify({ message: { content: answer } }) + '\n' + JSON.stringify({ done: true, done_reason: 'stop' }) + '\n',
      { status: 200, headers: { 'Content-Type': 'application/x-ndjson' } },
    ));
    const diagnostics: import('../../../src/correction/ports/aiProvider.ts').DiagnosticModelResult[] = [];
    await createGradingProvider({ endpoint: 'http://localhost:11434',
      analysisModel: 'gemma-4:26b', correctionMethod: 'generative' },
    completionServer(fetchMock as unknown as typeof fetch)).generate(scientificRequest, undefined, undefined, undefined,
      result => diagnostics.push(result));
    const body = readCompletionRequest(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body.options).not.toHaveProperty('temperature');
    expect(body.options).not.toHaveProperty('top_p');
    expect(body.options).not.toHaveProperty('top_k');
    expect(diagnostics[0]?.requestMetadata?.options).not.toHaveProperty('temperature');
  });

  it('garde 2048 tokens et think=false pour la référence directe sans raisonnement', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(
      JSON.stringify({ message: { content: grade } }) + '\n' + JSON.stringify({ done: true, done_reason: 'stop' }) + '\n',
      { status: 200, headers: { 'Content-Type': 'application/x-ndjson' } },
    ));
    await createGradingProvider({
      endpoint: 'http://localhost:11434', visionModel: '', analysisModel: 'qwen3.5:4b',
      correctionMethod: 'generative', thinking: false,
    }, completionServer(fetchMock as unknown as typeof fetch)).generate(request);
    const body = readCompletionRequest(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body).toMatchObject({ think: false, options: { num_predict: 2048 } });
    expect(body.options).not.toHaveProperty('temperature');
    expect(body.options).not.toHaveProperty('top_p');
    expect(body.options).not.toHaveProperty('top_k');
  });

  it('transmet directement le schéma au serveur OpenAI compatible configuré', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(
      'data: ' + JSON.stringify({ choices: [{ delta: { content: grade }, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n',
      { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
    ));
    const raw = await createGradingProvider({
      endpoint: 'https://ai.example/v1/chat/completions', apiCompatible: true, apiKey: 'DO_NOT_EXPORT',
      visionModel: 'unused-vision', analysisModel: 'qwen3.5-9b', correctionMethod: 'generative',
    }, completionServer(fetchMock as unknown as typeof fetch)).generate(request);
    expect(JSON.parse(raw)).toMatchObject({ finalScore: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://ai.example/v1/chat/completions');
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer DO_NOT_EXPORT');
    const body = JSON.parse(String(init?.body));
    expect(body.model).toBe('qwen3.5-9b');
    expect(body.messages[0].content).toEqual(expect.arrayContaining([
      { type: 'image_url', image_url: { url: 'data:image/png;base64,aW1hZ2U=', detail: 'high' } },
    ]));
  });

  it('translates sampling to standard Chat Completions without non-standard top_k', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(
      'data: ' + JSON.stringify({ choices: [{ delta: { content: grade }, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n',
      { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
    ));
    await createGradingProvider({
      endpoint: 'https://ai.example/v1/chat/completions', apiCompatible: true,
      analysisModel: 'gemma', correctionMethod: 'generative',
      analysisTemperature: 1, analysisTopP: 0.95, analysisTopK: 64,
    }, completionServer(fetchMock as unknown as typeof fetch)).generate(request);
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body).toMatchObject({ temperature: 1, top_p: 0.95 });
    expect(body).not.toHaveProperty('top_k');
  });

  it('stops a looping LM Studio Thinking Low response instead of grading partial JSON', async () => {
    const rubric = JSON.stringify({ title: 'Schéma', criteria: [{
      id: 'drawing', title: 'Dessin', maxPoints: 1,
      subcriteria: [{ id: 'contours', title: 'Contours', maxPoints: 1 }],
    }] });
    const fragments = [
      '{"criteria":{"drawing":{"evidence":"Le dessin occupe une grande partie de la page. ',
      ...Array.from({ length: 60 }, () => "part de l'image. "),
    ];
    const encoder = new TextEncoder();
    let cancelled = false;
    const sse = new ReadableStream<Uint8Array>({
      pull(controller) {
        const fragment = fragments.shift();
        if (fragment === undefined) {
          controller.enqueue(encoder.encode('data: {"choices":[{"delta":{},"finish_reason":"length"}]}\n\n'));
          controller.close();
          return;
        }
        controller.enqueue(encoder.encode('data: ' + JSON.stringify({
          choices: [{ delta: { content: fragment } }],
        }) + '\n\n'));
      },
      cancel() { cancelled = true; },
    });
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(sse, {
      status: 200, headers: { 'Content-Type': 'text/event-stream' },
    }));
    const diagnostics: import('../../../src/correction/ports/aiProvider.ts').DiagnosticModelResult[] = [];
    await expect(createGradingProvider({
      endpoint: 'https://macmini.local:8443/v1/chat/completions',
      apiCompatible: true, apiKey: '', analysisModel: 'google/gemma-4-26b-a4b-qat',
      visionModel: '', correctionMethod: 'generative', thinking: true, thinkingLevel: 'low',
    }, completionServer(fetchMock)).generate({ ...request, rubric }, undefined, undefined, undefined,
      (entry) => diagnostics.push(entry))).rejects.toThrow(/diagram-output:repetition/);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toMatchObject({
      reasoning_effort: 'low',
    });
    expect(cancelled).toBe(true);
    // Cancels the original HTTP fetch too (the inspector may hold a clone).
    expect((fetchMock.mock.calls[0]?.[1]?.signal as AbortSignal).aborted).toBe(true);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]?.error).toMatch(/Génération répétitive/);
    expect(diagnostics[0]?.raw).toContain("part de l'image.");
  });

  it('refuse de lancer une méthode générative directe avec un profil décisionnel', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    await expect(createGradingProvider({
      endpoint: 'http://localhost:1234/api/v1/chat', apiCompatible: true, visionModel: '', analysisModel: 'd1:3b', correctionMethod: 'decision',
    }, completionServer(fetchMock)).generate(request)).rejects.toThrow(/génératif direct/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

it.each([
  ['stop', 'Flèche visible', true],
  ['stop', '', false],
  ['length', 'Flèche visible', false],
])('valide la réparation locale après %s avec preuve %j', async (reason, evidence, accepted) => {
  const rubric = { title: 'Schéma', criteria: [{ id: 'leaf', title: 'Correspondance', maxPoints: 0.5 }] };
  const answer = JSON.stringify({ criteria: {
    leaf: { points: 0.5, evidence, confidence: 'high', questionForTeacher: '' },
  } }).slice(0, -1) + '**';
  const fetchMock = vi.fn(async () => new Response(
    JSON.stringify({ message: { content: answer } }) + '\n' +
    JSON.stringify({ done: true, done_reason: reason, eval_count: 130 }) + '\n',
  ));
  const diagnostic = vi.fn();
  const provider = createGradingProvider({ endpoint: 'http://localhost:11434', analysisModel: 'qwen:27b', correctionMethod: 'generative' }, completionServer(fetchMock));
  const result = provider.generate({ ...request, rubric: JSON.stringify(rubric) },
    undefined, undefined, undefined, diagnostic);
  if (accepted) {
    expect(JSON.parse(await result).finalScore).toBe(0.5);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(diagnostic).toHaveBeenCalledWith(expect.objectContaining({
      raw: answer, localJsonRepair: 'missing-root-brace-and-markdown-suffix',
    }));
  } else {
    await expect(result).rejects.toThrow(reason === 'length' ? /limite de génération/i : /inexploitable après la seconde tentative/);
    expect(fetchMock).toHaveBeenCalledTimes(reason === 'length' ? 1 : 2);
  }
});

const titleRubric = JSON.stringify({ title: 'Mitose', criteria: [{
  id: 'task-1-3', title: 'Titre', maxPoints: 0.33,
  subcriteria: [{ id: 'title-horizontal', title: 'Titre horizontal', maxPoints: 0.33 }],
}] });

it.each([
  ['notation initiale', [titleHorizontalResponse], 'diagram.direct-grading'],
  ['réparation complète', [titleHorizontalResponse.replace('"title-horizontal"', '"autre-id"'), titleHorizontalResponse], 'diagram.direct-repair'],
  ['réparation ciblée', [titleHorizontalResponse.replace('"points": 0.33', '"points": 1'),
    '{"points":0.33,"evidence":"Le texte du titre principal s’étend horizontalement sous l’ensemble des schémas.",}**'], 'diagram.direct-repair'],
] as const)('normalise une réponse Responses pendant la %s', async (_case, answers, promptId) => {
  let turn = 0;
  const fetchMock = vi.fn(async () => Response.json({
    id: 'resp_' + turn, status: 'completed', output_text: answers[turn++], usage: { output_tokens: 130 },
  }));
  const diagnostic = vi.fn();
  const provider = createGradingProvider({ endpoint: 'http://localhost:1234/v1/responses', apiCompatible: true,
    analysisModel: 'qwen3.8-27b', correctionMethod: 'generative' }, completionServer(fetchMock));
  const output = await provider.generate({ ...request, rubric: titleRubric }, undefined, undefined, undefined, diagnostic);
  expect(JSON.parse(output)).toMatchObject({ finalScore: 0.33, criteria: [{
    criterionId: 'task-1-3', subcriteria: [{ subcriterionId: 'title-horizontal', points: 0.33,
      evidence: expect.stringContaining('horizontalement sous') }],
  }] });
  expect(fetchMock).toHaveBeenCalledTimes(answers.length);
  expect(diagnostic).toHaveBeenLastCalledWith(expect.objectContaining({
    promptId, raw: answers.at(-1), localJsonRepair: expect.any(String),
  }));
});

it.each(['incomplete', 'cancelled', 'interrupted SSE'] as const)('rejette une réponse Responses %s même si les notes figurent dans le texte', async status => {
  const answer = titleHorizontalResponse + '}';
  const fetchMock = vi.fn(async () => status === 'interrupted SSE'
    ? new Response('data: ' + JSON.stringify({ type: 'response.output_text.delta', delta: answer }) + '\n\n',
      { headers: { 'Content-Type': 'text/event-stream' } })
    : Response.json({ id: 'resp_partial', status, output_text: answer, incomplete_details: { reason: 'max_output_tokens' } }));
  const provider = createGradingProvider({ endpoint: 'http://localhost:1234/v1/responses', apiCompatible: true,
    analysisModel: 'qwen3.8-27b', correctionMethod: 'generative' }, completionServer(fetchMock));
  await expect(provider.generate({ ...request, rubric: titleRubric })).rejects.toThrow(/interrompu|non terminée|limite de génération/i);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('utilise la même réparation locale lors de la réparation de la correction générative classique', async () => {
  const answers = ['{"criteria":', grade.slice(0, -1)];
  let turn = 0;
  const fetchMock = vi.fn(async () => new Response(
    JSON.stringify({ message: { content: answers[turn++] }, done: true, done_reason: 'stop' }) + '\n',
  ));
  const diagnostic = vi.fn();
  const provider = createGradingProvider({ endpoint: 'http://localhost:11434', model: 'qwen:27b', correctionMethod: 'generative' }, completionServer(fetchMock));
  const output = await provider.generate({ ...request, directGenerativeVision: false }, undefined, undefined, undefined, diagnostic);
  expect(output).toBe(grade);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(diagnostic).toHaveBeenLastCalledWith(expect.objectContaining({
    promptId: 'grading.full-repair', localJsonRepair: 'missing-root-brace',
  }));
});

it('rejette même un JSON complet quand les deux générations classiques atteignent leur limite', async () => {
  const fetchMock = vi.fn(async () => new Response(
    JSON.stringify({ message: { content: grade }, done: true, done_reason: 'length' }) + '\n',
  ));
  const provider = createGradingProvider({ endpoint: 'http://localhost:11434', model: 'qwen:27b', correctionMethod: 'generative' }, completionServer(fetchMock));
  await expect(provider.generate({ ...request, directGenerativeVision: false })).rejects.toThrow(/limite de génération/i);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});


it('répare une accolade racine manquante via LM Studio Responses avant la validation du sous-critère', async () => {
  const rubric = { title: 'Schéma', criteria: [{ id: 'task-2-0', title: 'Légendes', maxPoints: 0.5,
    subcriteria: [{ id: 'legends-horizontal', title: 'Horizontalité', maxPoints: 0.5 }] }] };
  // Synthetic fixture with the same nesting and missing delimiter as the incident.
  const answer = JSON.stringify({ criteria: { 'task-2-0': { evidence: 'Libellés visibles', confidence: 'high', questionForTeacher: '',
    subcriteria: { 'legends-horizontal': { points: 0.5, evidence: 'Écriture horizontale' } } } } }).slice(0, -1);
  const fetchMock = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({
    id: 'resp_test', status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: answer }] }],
    usage: { input_tokens: 2161, output_tokens: 132, total_tokens: 2293, output_tokens_details: { reasoning_tokens: 0 } },
  }), { headers: { 'Content-Type': 'application/json' } }));
  const diagnostic = vi.fn();
  const provider = createGradingProvider({ endpoint: 'http://localhost:1234/v1/responses', apiCompatible: true,
    analysisModel: 'qwen/qwen3.8-27b@4bit', correctionMethod: 'generative', gradingOutputTokens: 2048 }, completionServer(fetchMock));
  const raw = await provider.generate({ ...request, rubric: JSON.stringify(rubric) }, undefined, undefined, undefined, diagnostic);
  expect(JSON.parse(raw)).toMatchObject({ finalScore: 0.5 });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/v1/responses');
  expect(diagnostic).toHaveBeenCalledWith(expect.objectContaining({ raw: answer, localJsonRepair: 'missing-root-brace' }));
});
