import { describe, expect, it, vi } from 'vitest';
import { sendLmStudioZoomDiagramTurn, type ZoomConversation } from '../../../src/shared/adapters/ai/lmStudioDiagramZoom.ts';
import { cropOriginalDiagram } from '../../../src/shared/adapters/image/cropOriginalDiagram.ts';
import { createGradingProvider } from '../../../src/correction/adapters/ai/gradingProvider.ts';
import { gradeDiagramImages } from '../../../src/correction/ports/gradeDiagramImages.ts';
import { exportedZoomDiagnostics } from '../../../src/evaluation/domain/diagramZoomDiagnostics.ts';
import { subscribeGradingDiagnostics } from '../../../src/shared/ports/gradingDiagnostics.ts';
import { SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC } from '../../../src/correction/domain/scientificDiagramRubric.ts';

vi.mock('../../../src/shared/adapters/image/cropOriginalDiagram.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/shared/adapters/image/cropOriginalDiagram.ts')>();
  return { ...actual, cropOriginalDiagram: vi.fn(async (_image, region) => ({
    region, sourceWidth: 4000, sourceHeight: 3000, cropWidth: 800, cropHeight: 600,
    image: { mimeType: 'image/png', base64: 'Q1JPUA==' },
  })) };
});
const endpoint = 'https://mac-mini.test/api/v1/chat';
const originals = [{ mimeType: 'image/png', base64: 'T1JJR0lOQUw=' }];
const turn = { model: 'gemma-26b', think: false, omitReasoningParameter: true,
  messages: [{ content: 'Vérifie les traits', images: ['data:image/png;base64,UFJFVklFVw=='] }],
  options: { num_predict: 1024 } };
const region = { page: 1, x: 0.25, y: 0.2, width: 0.3, height: 0.4 };
const toolCall = (id: string, args = region) =>
  ({ type: 'function_call', name: 'inspect_region', call_id: id, arguments: JSON.stringify(args) });
const completion = (id: string, output: unknown[], outputTokens = 10) =>
  new Response('data: ' + JSON.stringify({ type: 'response.completed', response: {
    id, output, usage: { input_tokens: 20, output_tokens: outputTokens, total_tokens: 20 + outputTokens },
  } }) + '\n\n', { status: 200, headers: { 'Content-Type': 'text/event-stream' } });

describe('LM Studio on-demand smart zoom (Responses API)', () => {
  it('calls only the requested region, returns a visible crop, redacts diagnostics and reuses the same conversation', async () => {
    vi.mocked(cropOriginalDiagram).mockClear();
    const calls: Record<string, any>[] = [];
    const fetchMock: typeof fetch = async (url, init) => {
      expect(url).toBe('https://mac-mini.test/v1/responses');
      const body = JSON.parse(String(init?.body));
      calls.push(body);
      return calls.length === 1
        ? completion('resp_before_zoom', [toolCall('tool_1')])
        : completion('resp_final', [{ type: 'message', content: [{ type: 'output_text', text: '{"ok":true}' }] }]);
    };
    const conversation: ZoomConversation = {};
    const previews: string[] = [];
    const response = await sendLmStudioZoomDiagramTurn(endpoint, '', conversation, { ...turn, multimodalPrefix: 'Consigne commune' }, originals,
      { signal: new AbortController().signal }, fetchMock, value => previews.push(JSON.stringify(value)));
    expect(response.ok).toBe(true);
    expect(JSON.parse((await response.text()).trim()).message.content).toBe('{"ok":true}');
    expect(calls).toHaveLength(2);
    expect(calls.every(call => call.stream === true)).toBe(true);
    expect(calls[0].input[0].content[0]).toEqual({ type: 'input_text', text: 'Consigne commune' });
    expect(calls[0].input[0].content[1].image_url).toContain('UFJFVklFVw==');
    const prompt = calls[0].input[0].content.at(-1).text;
    expect(prompt).toContain('cadre la structure et les repères voisins utiles pour la distinguer, même sans légende');
    expect(prompt).toContain('indique que l’identification est incertaine');
    expect(prompt).toContain('cadre ensemble le dessin, le libellé et le trait de rappel entier');
    expect(prompt).toContain('si la légende est partagée, vérifie sur la vue d’ensemble');
    expect(calls[0].tools[0].name).toBe('inspect_region');
    expect(calls[0]).not.toHaveProperty('reasoning');
    expect(calls[1].previous_response_id).toBe('resp_before_zoom');
    expect(calls[1].input[0]).toMatchObject({ type: 'function_call_output', call_id: 'tool_1' });
    expect(calls[1].input[1].content[1].image_url).toContain('Q1JPUA==');
    expect(calls[1].input[1].content[1].image_url).not.toContain('T1JJR0lOQUw=');
    expect(calls[1].input[1].content[1].image_url).not.toContain('UFJFVklFVw==');
    expect(cropOriginalDiagram).toHaveBeenCalledWith(originals[0], region, expect.anything());
    expect(conversation.responseId).toBe('resp_final');
    expect(conversation.zoomHistory).toHaveLength(1);
    expect(previews.join('')).toContain('inspected');
    expect(exportedZoomDiagnostics(JSON.stringify({ attempts: previews.map(value => JSON.parse(value)) }))).toMatchObject({
      offered: true, observedRequests: 1, cropsPrepared: 1, rejected: 0, cropsInReadableResponses: 1,
      rounds: [
        { turn: 1, cropCount: 0, responseMs: expect.any(Number), inputTokens: 20, outputTokens: 10 },
        { turn: 2, cropCount: 1, responseMs: expect.any(Number), inputTokens: 20, outputTokens: 10 },
      ],
      events: [{ status: 'inspected', region, cropWidth: 800, cropHeight: 600, cropMs: expect.any(Number) }],
    });
    expect(previews.join('')).not.toContain('Q1JPUA==');
    expect(previews.join('')).not.toContain('UFJFVklFVw==');
  });

  it('rejects an interrupted SSE stream without executing a partial tool or advancing conversation', async () => {
    vi.mocked(cropOriginalDiagram).mockClear();
    const fetchMock: typeof fetch = async () => new Response(
      'data: ' + JSON.stringify({ type: 'response.output_item.added', item: toolCall('partial') }) + '\n\n',
      { headers: { 'Content-Type': 'text/event-stream' } });
    const conversation: ZoomConversation = {};
    await expect(sendLmStudioZoomDiagramTurn(endpoint, '', conversation, turn, originals, {}, fetchMock, () => {}))
      .rejects.toThrow('interrompu avant la réponse finale');
    expect(conversation.responseId).toBeUndefined();
    expect(cropOriginalDiagram).not.toHaveBeenCalled();
  });

  it('reads split UTF-8 SSE events and preserves terminal incomplete usage', async () => {
    const events = [
      { type: 'response.reasoning_text.delta', delta: 'réflexion' },
      { type: 'response.incomplete', response: { id: 'resp_limit',
        incomplete_details: { reason: 'max_output_tokens' }, output: [{ type: 'reasoning',
          content: [{ type: 'reasoning_text', text: 'réflexion' }] }], usage: { input_tokens: 7, output_tokens: 1024 } } },
    ];
    const bytes = new TextEncoder().encode(events.map(event => 'data: ' + JSON.stringify(event) + '\r\n\r\n').join(''));
    const fetchMock: typeof fetch = async () => new Response(new ReadableStream<Uint8Array>({
      start(controller) { for (let i = 0; i < bytes.length; i += 3) controller.enqueue(bytes.slice(i, i + 3)); controller.close(); },
    }), { headers: { 'Content-Type': 'text/event-stream' } });
    const conversation: ZoomConversation = {};
    const response = await sendLmStudioZoomDiagramTurn(endpoint, '', conversation, turn, originals, {}, fetchMock, () => {});
    expect(await response.json()).toMatchObject({ message: { content: '', thinking: 'réflexion' },
      done_reason: 'length', prompt_eval_count: 7, eval_count: 1024 });
    expect(conversation.responseId).toBeUndefined();
  });

  it('distinguishes an explicit Thinking OFF from omitting the parameter', async () => {
    const bodies: Record<string, any>[] = [];
    const fetchMock: typeof fetch = async (_url, init) => {
      bodies.push(JSON.parse(String(init?.body)));
      return completion('resp_final', [{ type: 'message', content: [{ type: 'output_text', text: 'ok' }] }]);
    };
    for (const config of [
      { think: false, omitReasoningParameter: false },
      { think: true, omitReasoningParameter: false },
      { think: false, omitReasoningParameter: true },
    ]) {
      await sendLmStudioZoomDiagramTurn(endpoint, '', {}, { ...turn, ...config }, originals, {}, fetchMock, () => {});
    }
    expect(bodies[0].reasoning).toEqual({ effort: 'none' });
    expect(bodies[1].reasoning).toEqual({ effort: 'medium' });
    expect(bodies[2]).not.toHaveProperty('reasoning');
  });

  it('extracts a final message after reasoning even if output_text is empty', async () => {
    const reasoning = { type: 'reasoning', content: [{ type: 'reasoning_text', text: 'Analyse intermédiaire' }] };
    const fetchMock: typeof fetch = async () => new Response(JSON.stringify({
      id: 'resp_final', status: 'completed', output_text: '',
      output: [reasoning, { type: 'message', content: [{ type: 'output_text', text: '{"ok":true}' }] }],
    }));
    const conversation: ZoomConversation = {};
    const response = await sendLmStudioZoomDiagramTurn(endpoint, '', conversation, turn, originals, {}, fetchMock, () => {});
    expect(JSON.parse(await response.text())).toMatchObject({
      message: { content: '{"ok":true}', thinking: 'Analyse intermédiaire' }, done_reason: 'stop',
    });
    expect(conversation.responseId).toBe('resp_final');
  });

  it('does not mistake a completed reasoning-only response for a grade', async () => {
    const fetchMock: typeof fetch = async () => new Response(JSON.stringify({
      id: 'resp_reasoning', status: 'completed',
      output: [{ type: 'reasoning', content: [{ type: 'reasoning_text', text: '{"ok":true}' }] }],
    }));
    const conversation: ZoomConversation = {};
    const response = await sendLmStudioZoomDiagramTurn(endpoint, '', conversation, turn, originals, {}, fetchMock, () => {});
    expect(JSON.parse(await response.text())).toMatchObject({
      message: { content: '', thinking: '{"ok":true}' }, done_reason: 'no_verdict',
    });
    expect(conversation.responseId).toBeUndefined();
  });

  it('propagates explicit or exhausted generation limits without advancing the conversation', async () => {
    for (const details of [
      { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } },
      { status: 'completed', usage: { output_tokens: 1024 } },
    ]) {
      const fetchMock: typeof fetch = async () => new Response(JSON.stringify({
        id: 'resp_limit', output: [{ type: 'reasoning', content: [{ type: 'reasoning_text', text: 'analyse' }] }],
        ...details,
      }));
      const conversation: ZoomConversation = {};
      const response = await sendLmStudioZoomDiagramTurn(endpoint, '', conversation, turn, originals, {}, fetchMock, () => {});
      expect(JSON.parse(await response.text())).toMatchObject({ message: { content: '' }, done_reason: 'length' });
      expect(conversation.responseId).toBeUndefined();
    }
  });

  it('honors a configured two-crop ceiling and explicitly requests a verdict', async () => {
    vi.mocked(cropOriginalDiagram).mockClear();
    const calls: Record<string, any>[] = [];
    const fetchMock: typeof fetch = async (_url, init) => {
      calls.push(JSON.parse(String(init?.body)));
      return calls.length === 1
        ? completion('resp_1', [toolCall('a'), toolCall('b', { ...region, x: 0.3 }), toolCall('c', { ...region, x: 0.4 })])
        : completion('resp_2', [{ type: 'message', content: [{ type: 'output_text', text: 'incertain' }] }]);
    };
    await sendLmStudioZoomDiagramTurn(endpoint, '', {}, { ...turn, zoomBudget: 2 }, originals, {}, fetchMock, () => {});
    expect(cropOriginalDiagram).toHaveBeenCalledTimes(2);
    expect(calls[1].tools).toBeUndefined();
    expect(calls[1].input.filter((item: {type: string}) => item.type === 'function_call_output')).toHaveLength(3);
  });

  it('does not silently trust invalid coordinates or unknown tool names', async () => {
    vi.mocked(cropOriginalDiagram).mockClear();
    const calls: Record<string, any>[] = [];
    const fetchMock: typeof fetch = async (_url, init) => {
      calls.push(JSON.parse(String(init?.body)));
      return calls.length === 1
        ? completion('resp_invalid', [toolCall('bad', { ...region, width: 1 }), { ...toolCall('other'), name: 'erase_file' }])
        : completion('resp_finished', [{ type: 'message', content: [{ type: 'output_text', text: 'incertain' }] }]);
    };
    await sendLmStudioZoomDiagramTurn(endpoint, '', {}, turn, originals, {}, fetchMock, () => {});
    expect(cropOriginalDiagram).not.toHaveBeenCalled();
    expect(calls[1].input[0].output).toContain('hors limites');
    expect(calls[1].input[1].output).toContain('non autorisé');
  });

  it('holds the configured zoom ceiling across repair calls but resets the budget for the next criterion', async () => {
    vi.mocked(cropOriginalDiagram).mockClear();
    const calls: Record<string, any>[] = [];
    const response = (id: string) => completion(id, [{
      type: 'message', content: [{ type: 'output_text', text: 'verdict' }],
    }]);
    const fetchMock: typeof fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      calls.push(body);
      if (calls.length === 1) return completion('resp_tool', [toolCall('a'), toolCall('b', { ...region, x: 0.3 })]);
      return response('resp_' + calls.length);
    };
    const conversation: { responseId?: string; zoomAttempts?: Record<string, number> } = {};
    const first = { ...turn, zoomBudget: 2, criterionLabel: '1/2 · Légendes' };
    await sendLmStudioZoomDiagramTurn(endpoint, '', conversation, first, originals, {}, fetchMock, () => {});
    expect(cropOriginalDiagram).toHaveBeenCalledTimes(2);
    expect(conversation.zoomAttempts?.['1/2 · Légendes']).toBe(2);
    await sendLmStudioZoomDiagramTurn(endpoint, '', conversation, first, originals, {}, fetchMock, () => {});
    expect(calls[2].tools).toBeUndefined();
    expect(cropOriginalDiagram).toHaveBeenCalledTimes(2);
    await sendLmStudioZoomDiagramTurn(endpoint, '', conversation, { ...turn,
      criterionLabel: '2/2 · Titre' }, originals, {}, fetchMock, () => {});
    expect(calls[3].tools?.[0]?.name).toBe('inspect_region');
  });

  it('allows successive adjustments, rejects repeated regions separately and recovers a reasoning-only verdict', async () => {
    vi.mocked(cropOriginalDiagram).mockClear();
    const calls: Record<string, any>[] = [];
    const conversation: ZoomConversation = {};
    const fetchMock: typeof fetch = async (_url, init) => {
      calls.push(JSON.parse(String(init?.body)));
      const i = calls.length;
      if (i === 1) return completion('resp_1', [toolCall('a')]);
      if (i === 2) return completion('resp_2', [toolCall('duplicate')]);
      if (i <= 5) return completion('resp_' + i, [toolCall('adjust_' + i, { ...region, width: 0.3 + i * 0.05 })]);
      if (i === 6) return completion('resp_6', [{ type: 'reasoning', content: [{ type: 'reasoning_text', text: 'Je dois conclure' }] }]);
      return completion('resp_final', [{ type: 'message', content: [{ type: 'output_text', text: '{"ok":true}' }] }]);
    };
    const result = await sendLmStudioZoomDiagramTurn(endpoint, '', conversation, turn, originals, {}, fetchMock, () => {});
    expect((await result.json()).message.content).toBe('{"ok":true}');
    expect(cropOriginalDiagram).toHaveBeenCalledTimes(4);
    expect(conversation.zoomAttempts?.['Barème complet']).toBe(4);
    expect(conversation.zoomRejections?.['Barème complet']).toBe(1);
    expect(calls[5].tools).toBeDefined();
    expect(calls[6].tools).toBeUndefined();
    expect(calls[6].previous_response_id).toBe('resp_6');
    expect(JSON.stringify(calls[6].input)).toContain('Termine maintenant');
  });

  it('propagates cancellation before contacting LM Studio', async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchMock = vi.fn<typeof fetch>();
    await expect(sendLmStudioZoomDiagramTurn(endpoint, '', {}, turn, originals,
      { signal: controller.signal }, fetchMock, () => {})).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uses explicitly selected Responses without enabling the zoom tool', async () => {
    const calls: Record<string, any>[] = [];
    const conversation: ZoomConversation = {};
    const fetchMock: typeof fetch = async (url, init) => {
      expect(url).toBe('https://mac-mini.test/v1/responses');
      calls.push(JSON.parse(String(init?.body)));
      return completion('resp_' + calls.length, [{ type: 'message', content: [{ type: 'output_text', text: 'ok' }] }]);
    };
    await sendLmStudioZoomDiagramTurn('https://mac-mini.test/v1/responses/', '', conversation, turn, [], {}, fetchMock, () => {}, undefined, false);
    await sendLmStudioZoomDiagramTurn('https://mac-mini.test/v1/responses/', '', conversation, turn, [], {}, fetchMock, () => {}, undefined, false);
    expect(calls[0].tools).toBeUndefined();
    expect(calls[0].input[0].content[0].type).toBe('input_image');
    expect(calls[1].previous_response_id).toBe('resp_1');
    expect(calls[1].input[0].content.some((x: {type: string}) => x.type === 'input_image')).toBe(false);
  });

  it('rejects reasoning-only output through the actual grading provider without awarding a grade', async () => {
    const rubric = { ...SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC,
      criteria: SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC.criteria.slice(0, 1).map(c => ({ ...c, subcriteria: [], maxPoints: 1 })) };
    const fetchMock: typeof fetch = async () => new Response(JSON.stringify({
      id: 'resp_reasoning_only', status: 'completed',
      output: [{ type: 'reasoning', summary: [{ type: 'summary_text', text: '{"criteria":{}}' }] }],
      usage: { output_tokens: 10 },
    }));
    const provider = createGradingProvider({
      endpoint, apiCompatible: true, correctionMethod: 'generative', analysisModel: 'gemma-26b',
      smartZoom: true, omitReasoningParameter: true,
    }, fetchMock);
    const onDiagnosticResult = vi.fn();
    await expect(gradeDiagramImages(provider, { rubric, question: 'Observer le dessin', images: originals, onDiagnosticResult }, true))
      .rejects.toThrow('LM Studio Responses a renvoyé un raisonnement mais aucune réponse finale exploitable');
    expect(onDiagnosticResult).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      raw: '', thinkingPresent: true,
      error: expect.stringContaining('LM Studio Responses a renvoyé un raisonnement mais aucune réponse finale exploitable'),
    }));
  });

  it('grades from SSE answer fragments when the completed payload omits the text', async () => {
    const rubric = { ...SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC,
      criteria: SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC.criteria.slice(0, 1).map(c => ({ ...c, subcriteria: [], maxPoints: 1 })) };
    const id = rubric.criteria[0].id;
    const answer = JSON.stringify({ criteria: { [id]: { points: 1, evidence: 'Titre présent', confidence: 'high', questionForTeacher: null } } });
    const fetchMock: typeof fetch = async () => new Response([
      { type: 'response.reasoning_text.delta', delta: 'Je cherche le titre.' },
      { type: 'response.output_text.delta', delta: answer.slice(0, 13) },
      { type: 'response.output_text.delta', delta: answer.slice(13) },
      { type: 'response.completed', response: { id: 'resp_grade', output: [] } },
    ].map(event => 'data: ' + JSON.stringify(event) + '\n\n').join(''), { headers: { 'Content-Type': 'text/event-stream' } });
    const provider = createGradingProvider({ endpoint, apiCompatible: true, correctionMethod: 'generative',
      analysisModel: 'gemma-26b', smartZoom: true }, fetchMock);
    const grade = await gradeDiagramImages(provider, { rubric, question: 'Observer le dessin', images: originals }, true);
    expect(grade.criteria[0]).toMatchObject({ points: 1 });
  });

  it('propagates zoom metadata through the real grading provider and repairs the final answer even when cumulative tokens exceed the turn budget', async () => {
    const rubric = { ...SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC,
      criteria: SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC.criteria.slice(0, 1).map(c => ({ ...c, subcriteria: [], maxPoints: 1 })) };
    const id = rubric.criteria[0]!.id;
    const answer = JSON.stringify({ criteria: { [id]: { points: 1, evidence: 'Structure visible', confidence: 'high', questionForTeacher: null } } });
    let calls = 0;
    const fetchMock: typeof fetch = async () => ++calls === 1
      ? completion('resp_zoom', [toolCall('zoom_1')], 50)
      : completion('resp_grade', [{ type: 'message', content: [{ type: 'output_text', text: answer.slice(0, -1) }] }], 2040);
    const provider = createGradingProvider({ endpoint, apiCompatible: true, correctionMethod: 'generative',
      analysisModel: 'gemma-26b', smartZoom: true }, fetchMock);
    const onDiagnosticResult = vi.fn();
    const grade = await gradeDiagramImages(provider, { rubric, question: 'Observer le dessin', images: originals, onDiagnosticResult }, true);
    expect(grade.finalScore).toBe(1);
    expect(calls).toBe(2);
    expect(onDiagnosticResult).toHaveBeenCalledWith(expect.objectContaining({
      localJsonRepair: 'missing-root-brace', generatedTokens: 2090,
    }));
    const payload = onDiagnosticResult.mock.calls[0]![0].requestPayload;
    const diagnostics = exportedZoomDiagnostics(payload, rubric);
    expect(diagnostics).toMatchObject({ offered: true, observedRequests: 1, cropsPrepared: 1, cropsInReadableResponses: 1,
      rounds: [{ criterionId: id, cropCount: 0 }, { criterionId: id, cropCount: 1 }],
      events: [{ criterionId: id, status: 'inspected', region }] });
    expect(JSON.stringify(diagnostics)).not.toContain('Q1JPUA==');
  });

  it('preserves a full photo only in the first criterion request and continues with the same response ID', async () => {
    const rubric = { ...SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC,
      criteria: SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC.criteria.slice(0, 2).map(c => ({ ...c, subcriteria: [], maxPoints: 1 })) };
    const calls: Record<string, any>[] = [];
    const fetchMock: typeof fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      calls.push(body);
      const id = rubric.criteria[calls.length - 1].id;
      const output = JSON.stringify({ criteria: { [id]: { evidence: 'Structure visible', points: 1, confidence: 'high', questionForTeacher: '' } } });
      return completion('resp_' + calls.length, [{ type: 'message', content: [{ type: 'output_text', text: output }] }]);
    };
    const provider = createGradingProvider({
      endpoint, apiCompatible: true, correctionMethod: 'generative', analysisModel: 'gemma-26b',
      smartZoom: true, omitReasoningParameter: true,
    }, fetchMock);
    const grade = await gradeDiagramImages(provider, { rubric, question: 'Observer le dessin', images: originals }, true);
    expect(grade.criteria).toHaveLength(2);
    expect(calls).toHaveLength(2);
    expect(calls[0].input[0].content.some((x: {type:string}) => x.type === 'input_image')).toBe(true);
    expect(calls[1].input[0].content.some((x: {type:string}) => x.type === 'input_image')).toBe(false);
    expect(calls[1].previous_response_id).toBe('resp_1');
  });
});

describe('adaptive inspections', () => {
  const message = (text: string) => [{ type: 'message', content: [{ type: 'output_text', text }] }];
  const inspection = { kind: 'visual', detail: 'libellé', reason: 'illisible', zone: 'coin droit', verify: 'nom' };
  const run = (copy: { used: number; limit: number }, answer: string, seen: any[]) => {
    const conversation: ZoomConversation = { adaptive: { copy, id: 'leaf', leaf: { inspected: [], used: 0, rejected: 0 } } };
    return sendLmStudioZoomDiagramTurn(endpoint, '', conversation, turn, originals, {}, async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      seen.push(body);
      const output = seen.length === 1 ? message(answer) : body.tools ? [toolCall('inspect')] : message('{"criteria":{}}');
      return completion('resp_' + seen.length, output);
    }, () => {});
  };

  it.each([{ points: 0 }, { inspection: { ...inspection, kind: 'rubric' }, questionForTeacher: 'Quel barème ?' }])(
    'returns a certain or non-visual result after one tool-free turn', async answer => {
      const calls: any[] = [];
      const response = await run({ used: 0, limit: 2 }, JSON.stringify(answer), calls);
      expect(JSON.parse((await response.json()).message.content)).toEqual(answer);
      expect(calls).toHaveLength(1);
      expect(calls[0].tools).toBeUndefined();
    });

  it.each(['valid', 'local repair', 'targeted repair', 'uncertain', 'absent', 'internal'] as const)(
    'processes the tool-free conclusion after two rejected zooms: %s', async mode => {
    const title = SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC.criteria[1]!;
    const horizontal = title.subcriteria!.find(sub => sub.id === 'title-horizontal')!;
    const rubric = { ...SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC,
      criteria: [{ ...title, maxPoints: .33, subcriteria: [horizontal] }] };
    const evidence = 'Le titre est horizontal sur la vue globale.';
    const answer = { criteria: { 'task-0': { evidence, confidence: mode === 'uncertain' ? 'low' : 'high', questionForTeacher: '',
      subcriteria: { 'title-horizontal': { points: mode === 'targeted repair' ? 1 : .33, evidence } } } } };
    const calls: any[] = [];
    const diagnostic = vi.fn();
    const listener = subscribeGradingDiagnostics(diagnostic);
    const onSubcriterion = vi.fn();
    const fetchMock: typeof fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      calls.push(body);
      if (calls.length === 1) return completion('resp_initial', message(JSON.stringify({ ...answer, inspection })));
      if (calls.length <= 3) return completion('resp_rejected_' + calls.length, [toolCall('inspect_' + calls.length, { ...region, page: 99 })]);
      if (mode === 'targeted repair' && calls.length === 5) {
        expect(body.input[0].content.at(-1).text).toContain('title-horizontal');
        return completion('resp_repaired', message(JSON.stringify({ points: .33, evidence })));
      }
      if (mode === 'internal') throw new TypeError('Invariant du moteur simulé');
      const text = JSON.stringify(answer);
      return new Response([
        { type: 'response.reasoning_text.delta', delta: 'Je vérifie le titre sur la vue globale.' },
        { type: 'response.output_text.delta', delta: mode === 'absent' ? '' : mode === 'local repair' ? text.slice(0, -1) : text },
        { type: 'response.completed', response: { id: 'resp_final', status: 'completed', output: [],
          usage: { output_tokens: 231, output_tokens_details: { reasoning_tokens: 80 } } } },
      ].map(event => 'data: ' + JSON.stringify(event) + '\n\n').join(''),
      { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    };
    const createProvider = () => createGradingProvider({ endpoint, apiCompatible: true,
      analysisModel: 'qwen3.8-27b', thinking: true, thinkingLevel: 'low', correctionMethod: 'generative', smartZoom: true, gradingOutputTokens: 4096 }, fetchMock);
    try {
      const pending = gradeDiagramImages(createProvider(), { rubric, question: 'Observer le dessin', images: originals,
        execution: { level: 1, createProvider, granularity: 'subcriterion' }, onSubcriterion }, true, undefined, true);
      if (mode === 'absent' || mode === 'internal') {
        const failure = mode === 'absent' ? 'generation' : 'engine';
        await expect(pending).rejects.toThrow(mode === 'absent' ? 'aucune réponse finale exploitable' : 'Erreur interne');
        expect(onSubcriterion).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ proposal: undefined }));
        expect(diagnostic).toHaveBeenCalledWith(expect.objectContaining({ type: 'call', call: expect.objectContaining({
          validation: 'not-run', failure, ...(mode === 'absent' && { providerStatus: 'completed' }),
        }) }));
        expect(diagnostic).toHaveBeenCalledWith(expect.objectContaining({ type: 'result', result: 'failed',
          failure, retryStopped: 'not-retryable', attempts: 1 }));
      } else {
        const grade = await pending;
        const uncertain = mode === 'uncertain';
        expect(grade.finalScore).toBe(uncertain ? 0 : .33);
        expect(grade.scoreIncomplete ?? false).toBe(uncertain);
        expect(grade.questionsForTeacher).toHaveLength(uncertain ? 1 : 0);
        expect(onSubcriterion).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
          proposal: expect.objectContaining({ points: .33 }),
        }));
        if (mode === 'targeted repair') {
          expect(diagnostic).toHaveBeenCalledWith(expect.objectContaining({ type: 'call', call: expect.objectContaining({
            validation: 'invalid', syntax: 'valid', purpose: 'grading', failure: 'rubric',
          }) }));
        }
        expect(diagnostic).toHaveBeenCalledWith(expect.objectContaining({ type: 'call', call: expect.objectContaining({
          validation: 'valid', syntax: mode === 'local repair' ? 'repairable' : 'valid', providerStatus: 'completed', attempt: 1,
          ...(mode !== 'targeted repair' && { rejectedZooms: 2 }),
        }) }));
        expect(diagnostic).toHaveBeenCalledWith(expect.objectContaining({ type: 'result', result: uncertain ? 'review' : 'validated', attempts: 1 }));
      }
      expect(calls).toHaveLength(mode === 'targeted repair' || mode === 'absent' ? 5 : 4);
      expect(calls[3]).toMatchObject({ previous_response_id: 'resp_rejected_3', reasoning: { effort: 'low' }, max_output_tokens: 4096 });
      expect(calls[3].tools).toBeUndefined();
    } finally { listener(); }
  });

  it('repairs simultaneous visual requests and shares one reservation', async () => {
    const copy = { used: 0, limit: 1 };
    const batches: any[][] = [[], [], []];
    await Promise.all(batches.map(calls => run(copy, JSON.stringify({ inspection }).slice(0, -1), calls)));
    expect(copy.used).toBe(1);
    expect(batches.flat().filter(call => JSON.stringify(call.input).includes('Q1JPUA=='))).toHaveLength(1);
    expect(batches.every(calls => !calls[0].tools && !calls.at(-1).tools)).toBe(true);
  });
});
