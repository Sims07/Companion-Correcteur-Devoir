import { afterEach, expect, it, vi } from 'vitest';
import { createOllamaProvider } from '../src/correction/adapters/ai/ollamaProvider.ts';
import { gradeDiagramImages } from '../src/correction/ports/gradeDiagramImages.ts';
import type { Rubric } from '../src/correction/domain/rubric.ts';
import { summarizeResponsesRounds } from '../src/evaluation/application/diagramConcurrencyBenchmark.ts';
import { sendLmStudioZoomDiagramTurn } from '../src/shared/adapters/ai/lmStudioDiagramZoom.ts';
import { parseAiModelConfiguration } from '../src/shared/domain/aiModelProfiles.ts';
import type { ResponsesRoundMetrics } from '../src/shared/domain/sharedResponsesContext.ts';

const endpoint = 'http://localhost:1234/v1/responses';
const images = [{ fileName: 'Synthèse', mimeType: 'image/png', base64: 'YQ==' }];
const question = 'Consigne commune synthétique';
const rubric: Rubric = { title: 'Schéma', criteria: [{
  id: 'diagram', title: 'Dessin', description: 'Observable', maxPoints: 19,
  subcriteria: Array.from({ length: 19 }, (_, i) => ({ id: 'leaf-' + i, title: 'Feuille ' + i, description: 'Visible', maxPoints: 1 })),
}] };
const makeProvider = (fetchMock: typeof fetch) => () => createOllamaProvider({
  endpoint, apiCompatible: true, analysisModel: 'vision', correctionMethod: 'generative', multimodalPrefixMode: 'parallel',
}, fetchMock);
const completed = (output_text: string, id?: string, usage?: object) => ({ status: 'completed', id, output_text, usage });

function answer(prompt: string) {
  const schema = JSON.parse(prompt.split('Réponds avec un JSON conforme à ce schéma :\n').at(-1)!);
  const criteria = schema.properties.criteria.properties;
  const [criterion] = Object.keys(criteria);
  const [leaf] = Object.keys(criteria[criterion!].properties.subcriteria.properties);
  return JSON.stringify({ criteria: { [criterion!]: {
    evidence: 'Visible', confidence: 'high', questionForTeacher: '',
    subcriteria: { [leaf!]: { points: 1, evidence: 'Visible' } },
  } } });
}

afterEach(() => vi.unstubAllGlobals());

function prepareImages() {
  vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 800, height: 600, close() {} })));
  vi.stubGlobal('document', {});
}

it.each([4, 8] as const)('une mère suivie de 19 branches isolées à ×%i, sur deux exécutions', async level => {
  prepareImages();
  let parent = 0, outstanding = 0, peak = 0;
  const ids: string[] = [];
  let parentReady = false;
  const createProvider = makeProvider(async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    const content = body.input[0].content;
    expect(body.instructions).toBeUndefined();
    if (!body.previous_response_id) {
      expect(body.store).toBe(true);
      expect(body.max_output_tokens).toBe(16);
      expect(content[0].text).toContain(question);
      expect(content[1].image_url).toBe('data:image/png;base64,YQ==');
      expect(JSON.stringify(content)).not.toContain('leaf-');
      parentReady = false;
      await new Promise(resolve => setTimeout(resolve, 1));
      parentReady = true;
      return Response.json(completed('OK', 'resp_parent' + ++parent, { input_tokens_details: { cached_tokens: 0 } }));
    }
    expect(parentReady).toBe(true);
    expect(body.previous_response_id).toBe('resp_parent' + parent);
    expect(body.store).toBe(false);
    expect(content).toHaveLength(1);
    expect(content[0].text).not.toContain(question);
    peak = Math.max(peak, ++outstanding);
    await new Promise(resolve => setTimeout(resolve, 1));
    outstanding--;
    ids.push(body.previous_response_id);
    const output = completed(answer(content[0].text));
    return new Response('data: ' + JSON.stringify({ type: 'response.output_text.delta', delta: output.output_text }) + '\n\n' +
      'data: ' + JSON.stringify({ type: 'response.completed', response: output }) + '\n\n',
    { headers: { 'Content-Type': 'text/event-stream' } });
  });
  for (let run = 1; run <= 2; run++) {
    const rounds: ResponsesRoundMetrics[] = [];
    const result = await gradeDiagramImages(createProvider(), {
      images, question, rubric, syntheticSharedContext: true,
      execution: { level, granularity: 'subcriterion', createProvider },
      onResponsesRound: round => rounds.push(round),
    }, true);
    expect(result.finalScore).toBe(19);
    expect(ids.slice((run - 1) * 19)).toEqual(Array(19).fill('resp_parent' + run));
    expect(summarizeResponsesRounds(rounds)).toMatchObject({ requests: 20, originalImages: 1, crops: 0 });
    expect(summarizeResponsesRounds(rounds).cachedPromptTokens).toBeUndefined();
    expect(rounds[0]?.cachedPromptTokens).toBe(0);
    expect(rounds[1]?.ttftMs).toBeGreaterThanOrEqual(0);
  }
  expect(parent).toBe(2);
  expect(peak).toBe(level);
});

it('reconstruit une seule fois après plusieurs pertes, conserve les notes et signale le repli', async () => {
  prepareImages();
  let parents = 0;
  const events: string[] = [];
  const accepted: string[] = [];
  const createProvider = makeProvider(async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    const content = body.input[0].content;
    const prompt = content.at(-1).text;
    if (body.store && !body.previous_response_id) return Response.json(completed('OK', 'resp_parent' + ++parents));
    const output = answer(prompt);
    if (body.previous_response_id && !output.includes('"leaf-0"')) {
      if (body.previous_response_id === 'resp_parent1') return Response.json({ error: { message: 'previous_response_id expired' } }, { status: 404 });
      return new Response('data: ' + JSON.stringify({ type: 'error', message: 'previous_response_id expired' }) + '\n\n',
        { headers: { 'Content-Type': 'text/event-stream' } });
    }
    accepted.push(output);
    return Response.json(completed(output));
  });
  const result = await gradeDiagramImages(createProvider(), {
    images, question, rubric, syntheticSharedContext: true,
    execution: { level: 4, granularity: 'subcriterion', createProvider },
    onSharedContext: event => events.push(event.phase),
  }, true);
  expect(result.finalScore).toBe(19);
  expect(parents).toBe(2);
  expect(events).toEqual(['creating', 'rebuilding', 'fallback']);
  expect(accepted).toHaveLength(19);
  expect(new Set(accepted).size).toBe(19);
});

it('annule la création de la mère et ne démarre aucune branche', async () => {
  prepareImages();
  const abort = new AbortController();
  const fetchMock = vi.fn<typeof fetch>(async (_url, init) => {
    abort.abort();
    init?.signal?.throwIfAborted();
    return Response.json(completed('OK', 'resp_parent'));
  });
  const createProvider = makeProvider(fetchMock);
  await expect(gradeDiagramImages(createProvider(), {
    images, question, rubric, signal: abort.signal, syntheticSharedContext: true,
    execution: { level: 4, granularity: 'subcriterion', createProvider },
  }, true)).rejects.toMatchObject({ name: 'AbortError' });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('préserve le zéro déclaré et limite le réglage profil à Responses local', () => {
  const emptyRound = { role: 'parent', originalImages: 1, crops: 0, requestBodyBytes: 100, elapsedMs: 3 } as const;
  expect(summarizeResponsesRounds([emptyRound]).cachedPromptTokens).toBeUndefined();
  expect(summarizeResponsesRounds([{ ...emptyRound, cachedPromptTokens: 0 }]).cachedPromptTokens).toBe(0);
  for (const selectedEndpoint of [endpoint, 'https://api.example.com/v1/responses', 'http://localhost:1234/api/v1/chat']) {
    const raw = { endpoint: selectedEndpoint, apiCompatible: true, sharedResponsesLab: true };
    expect(parseAiModelConfiguration(JSON.stringify(raw)).sharedResponsesLab).toBe(selectedEndpoint === endpoint ? true : undefined);
  }
});

it('rattache le recadrage à la fille, sans image originale dans ses tours', async () => {
  vi.stubGlobal('createImageBitmap', async () => ({ width: 1600, height: 1200, close() {} }));
  vi.stubGlobal('document', { createElement: () => ({
    getContext: () => ({ drawImage() {}, fillRect() {} }),
    toDataURL: () => 'data:image/png;base64,cmVjYWRyYWdl',
  }) });
  const rounds: ResponsesRoundMetrics[] = [];
  const seen: string[] = [];
  await sendLmStudioZoomDiagramTurn(endpoint, '', { responseId: 'resp_parent' }, {
    model: 'vision', contextRole: 'child', store: true, think: false, options: {},
    messages: [{ content: 'Inspecte cette structure.' }], onRound: round => rounds.push(round),
  }, images, {}, async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    seen.push(body.previous_response_id);
    if (seen.length === 1) return Response.json({ id: 'resp_child', status: 'completed',
      output: [{ type: 'function_call', name: 'inspect_region', call_id: 'inspection',
        arguments: JSON.stringify({ page: 1, x: 0.1, y: 0.1, width: 0.2, height: 0.2 }) }] });
    expect(body.input[0]).toMatchObject({ type: 'function_call_output', call_id: 'inspection' });
    expect(body.input[1].content[1]).toMatchObject({ type: 'input_image', image_url: 'data:image/png;base64,cmVjYWRyYWdl' });
    return Response.json(completed('Visible', 'resp_zoom'));
  }, () => {});
  expect(seen).toEqual(['resp_parent', 'resp_child']);
  expect(rounds.map(({ role, originalImages, crops }) => [role, originalImages, crops])).toEqual([
    ['child', 0, 0], ['continuation', 0, 1],
  ]);
});

it('le microtest vérifie le texte hérité, l’isolation, le parallélisme et le zoom', async () => {
  vi.stubGlobal('createImageBitmap', async () => ({ width: 320, height: 240, close() {} }));
  vi.stubGlobal('document', { createElement: () => ({
    getContext: () => ({ drawImage() {}, fillRect() {} }),
    toDataURL: () => 'data:image/png;base64,YQ==',
  }) });
  const { runSharedResponsesMicrotest } = await import('../src/evaluation/application/sharedResponsesMicrotest.ts');
  const config = parseAiModelConfiguration(JSON.stringify({ endpoint, apiCompatible: true, analysisModel: 'vision' }));
  const rounds: ResponsesRoundMetrics[] = [];
  let parallel = 0, peak = 0;
  await runSharedResponsesMicrotest(config, new AbortController().signal, () => {}, round => rounds.push(round),
    async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      const prompt = body.input[0].content?.at(-1)?.text;
      if (!body.previous_response_id) {
        expect(prompt).toContain('OBSERVATION');
        return Response.json(completed('OK', 'resp_parent'));
      }
      if (body.previous_response_id === 'resp_branch') {
        expect(body.input[1].content[1].type).toBe('input_image');
        return Response.json(completed('ROUGE', 'resp_final'));
      }
      expect(body.previous_response_id).toBe('resp_parent');
      if (body.tools) return Response.json({ status: 'completed', id: 'resp_branch', output: [{
        type: 'function_call', name: 'inspect_region', call_id: 'zoom',
        arguments: JSON.stringify({ page: 1, x: 0.35, y: 0.35, width: 0.2, height: 0.2 }),
      }] });
      peak = Math.max(peak, ++parallel);
      await new Promise(resolve => setTimeout(resolve, 1));
      parallel--;
      return Response.json(completed(prompt.includes('ce marqueur') ? 'OBSERVATION ROUGE ' + prompt.split(' ').at(-1) : 'BLEU'));
    });
  expect(peak).toBe(2);
  expect(rounds.map(round => round.role)).toEqual(['parent', 'child', 'child', 'child', 'child', 'child', 'continuation']);
});
