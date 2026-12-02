import { prepareVisionPages } from '../src/shared/adapters/image/resizeVisionImage.ts';
import { arrowContext } from '../src/shared/adapters/image/arrowContext.ts';
import { afterEach, expect, it, vi } from 'vitest';
import { createOllamaProvider } from '../src/correction/adapters/ai/ollamaProvider.ts';
import { gradeDiagramImages } from '../src/correction/ports/gradeDiagramImages.ts';
import type { GradingProvider } from '../src/correction/ports/aiProvider.ts';
import type { Rubric } from '../src/correction/domain/rubric.ts';
import { parseMultimodalPrefixMode, type MultimodalPrefixMode } from '../src/shared/domain/multimodalPrefix.ts';

const rubric: Rubric = { title: 'Schéma', criteria: ['titre', 'position'].map(id => ({
  id, title: id, description: 'Constat visuel', maxPoints: 1,
})) };
const images = ['YQ==', 'Yg=='].map((base64, index) => ({ fileName: 'page' + index, mimeType: 'image/png', base64 }));
const question = 'Consigne synthétique';
const answer = (id: string) => JSON.stringify({
  criteria: { [id]: { points: 1, evidence: 'Visible', confidence: 'high', questionForTeacher: '' } },
});
const frame = (value: unknown) => 'data: ' + JSON.stringify(value) + '\n\n';

afterEach(() => vi.unstubAllGlobals());

it('valide strictement le réglage expérimental des anciens profils', () => {
  expect(parseMultimodalPrefixMode('first-useful')).toBe('first-useful');
  for (const value of [undefined, false, '', 'shared', ['parallel']]) {
    expect(parseMultimodalPrefixMode(value)).toBeUndefined();
  }
});

it.each(['responses', 'native', 'compatible', 'ollama'])('stabilise le préfixe et l’ordre des pages pour %s', async transport => {
  const endpoints = {
    responses: 'http://localhost:1234/v1/responses', native: 'http://localhost:1234/api/v1/chat',
    compatible: 'http://localhost:8080/v1/chat/completions', ollama: 'http://localhost:11434',
  };
  const calls: { model: string; prefix: string; pages: string[]; suffix: string }[] = [];
  const traces = vi.fn();
  const fetchMock: typeof fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    expect(body).not.toHaveProperty('cache_prompt');
    expect(body).not.toHaveProperty('prompt_cache_key');
    expect(body).not.toHaveProperty('multimodalPrefix');
    expect(body).not.toHaveProperty('previous_response_id');
    const id = rubric.criteria[calls.length % 2]!.id;
    let prefix: string, pages: string[], suffix: string;
    if (transport === 'responses') {
      const [common, page1, page2, variable] = body.input[0].content;
      expect(common.type).toBe('input_text');
      expect([page1.type, page2.type]).toEqual(['input_image', 'input_image']);
      expect(body.store).toBe(false);
      expect(body.reasoning).toEqual({ effort: 'none' });
      [prefix, pages, suffix] = [common.text, [page1.image_url, page2.image_url], variable.text];
    } else if (transport === 'native') {
      expect(body.store).toBe(false);
      const [page1, page2, variable] = body.input;
      [prefix, pages, suffix] = [body.system_prompt, [page1.data_url, page2.data_url], variable.content];
    } else if (transport === 'compatible') {
      const [system, user] = body.messages;
      const [page1, page2, variable] = user.content;
      expect(system.role).toBe('system');
      [prefix, pages, suffix] = [system.content, [page1.image_url.url, page2.image_url.url], variable.text];
    } else {
      const [system, user] = body.messages;
      expect(system.role).toBe('system');
      [prefix, pages, suffix] = [system.content, user.images, user.content];
    }
    expect(suffix).toContain('"id":"' + id + '"');
    expect(suffix).not.toContain(question);
    calls.push({ model: body.model, prefix, pages, suffix });
    if (transport === 'responses') return Response.json({
      status: 'completed', output_text: answer(id), usage: { input_tokens: 24, input_tokens_details: { cached_tokens: calls.length === 1 ? 0 : 18 } },
    });
    if (transport === 'native') return new Response(frame({ type: 'message.delta', content: answer(id) }) + frame({ type: 'chat.end', result: {} }));
    if (transport === 'compatible') return new Response(frame({ choices: [{ delta: { content: answer(id) }, finish_reason: 'stop' }] }) + frame('[DONE]'));
    return new Response(JSON.stringify({ message: { content: answer(id) }, done: true, prompt_eval_cached_count: 12 }));
  };
  for (const changed of [false, true]) {
    const provider = createOllamaProvider({ endpoint: endpoints[transport as keyof typeof endpoints], apiCompatible: transport !== 'ollama',
      analysisModel: changed ? 'modèle-b' : 'modèle-a', correctionMethod: 'generative', multimodalPrefixMode: 'sequential' }, fetchMock);
    const grade = await gradeDiagramImages(provider, {
      rubric, question: question + (changed ? ' bis' : ''), images: changed ? [...images].reverse() : images,
      multimodalPrefixMode: 'sequential', onDiagnosticResult: traces,
    }, true);
    expect(grade.finalScore).toBe(2);
  }
  expect(calls[0]!.prefix).toBe(calls[1]!.prefix);
  expect(calls[0]!.pages).toEqual(calls[1]!.pages);
  expect(calls[0]!.suffix).not.toBe(calls[1]!.suffix);
  expect(calls[2]!.pages).toEqual([...calls[0]!.pages].reverse());
  expect(calls[2]!.prefix).not.toBe(calls[0]!.prefix);
  expect(calls[2]!.model).not.toBe(calls[0]!.model);
  if (transport === 'responses') {
    expect(traces).toHaveBeenCalledWith(expect.objectContaining({ promptVersion: 1, cachedPromptTokens: 0 }));
    expect(traces).toHaveBeenCalledWith(expect.objectContaining({ cachedPromptTokens: 18 }));
  }
});

it.each([['parallel', 8], ['first-useful', 8], ['sequential', 1]] as const)(
  'évalue vingt sous-critères avec le protocole %s', async (mode, expectedPeak) => {
    const checkDecode = vi.fn(async () => ({ width: 800, height: 600, close() {} }));
    vi.stubGlobal('createImageBitmap', checkDecode);
    vi.stubGlobal('document', {});
    const subRubric: Rubric = { ...rubric, criteria: [{ ...rubric.criteria[0], maxPoints: 20,
      subcriteria: Array.from({ length: 20 }, (_, i) => ({ id: 'leaf-' + i, title: 'Feuille ' + i, description: 'Visible', maxPoints: 1 })),
    }] };
    const completed: string[] = [];
    const countAtDispatch: number[] = [];
    let active = 0, peak = 0;
    const generate: GradingProvider['generate'] = async request => {
      const part = (JSON.parse(request.rubric) as Rubric).criteria[0]!;
      countAtDispatch.push(completed.length);
      peak = Math.max(peak, ++active);
      expect(await request.prepareDiagramPages?.()).toEqual(images);
      await new Promise(resolve => setTimeout(resolve, 1));
      --active;
      completed.push(part.id);
      return JSON.stringify({ criteria: [{ criterionId: part.id, points: 1, confidence: 'high', evidence: 'Visible',
        subcriteria: [{ subcriterionId: part.subcriteria![0]!.id, points: 1, evidence: 'Visible' }],
      }] });
    };
    const createProvider = () => ({ id: 'mock', generate, prepareVisionPages, arrowContext });
    expect(await gradeDiagramImages(createProvider(), {
      rubric: subRubric, question, images, multimodalPrefixMode: mode as MultimodalPrefixMode,
      execution: { level: 8, granularity: 'subcriterion', createProvider },
    }, true)).toMatchObject({ finalScore: 20 });
    expect(peak).toBe(expectedPeak);
    expect(new Set(completed).size).toBe(20);
    expect(countAtDispatch[1]).toBe(mode === 'parallel' ? 0 : 1);
    expect(checkDecode).toHaveBeenCalledTimes(images.length);
  },
);

it('arrête le protocole après la première unité et conserve son résultat partiel', async () => {
  const controller = new AbortController();
  const generate = vi.fn(async () => answer('titre'));
  const provider = { id: 'mock', generate };
  await expect(gradeDiagramImages(provider, {
    rubric, images, question, signal: controller.signal, multimodalPrefixMode: 'first-useful',
    execution: { level: 2, createProvider: () => provider },
    onCriterion: (_index, _title, proposal) => { if (proposal) controller.abort(); },
  }, true)).rejects.toMatchObject({ name: 'AbortError' });
  expect(generate).toHaveBeenCalledTimes(1);
});

it('une réparation serveur conserve le préfixe et renvoie les deux pages sans réponse précédente', async () => {
  const inputs: unknown[][] = [];
  const fetchMock: typeof fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    expect(body.previous_response_id).toBeUndefined();
    inputs.push(body.input[0].content);
    return Response.json({ status: 'completed', id: 'resp_ancien',
      output_text: inputs.length === 1 ? 'illisible' : answer('titre') });
  };
  const provider = createOllamaProvider({
    endpoint: 'http://localhost:1234/v1/responses', apiCompatible: true, analysisModel: 'vision',
    correctionMethod: 'generative', multimodalPrefixMode: 'parallel',
  }, fetchMock);
  const proposal = await gradeDiagramImages(provider, {
    rubric: { ...rubric, criteria: rubric.criteria.slice(0, 1) }, images, question, multimodalPrefixMode: 'parallel',
  }, true);
  expect(proposal.finalScore).toBe(1);
  expect(inputs).toHaveLength(2);
  expect(inputs[0]!.slice(0, -1)).toEqual(inputs[1]!.slice(0, -1));
  expect(inputs[0]!.at(-1)).not.toEqual(inputs[1]!.at(-1));
});

it('reprend une génération vide arrêtée au plafond avec le même préfixe', async () => {
  const calls: { input: unknown; max_output_tokens: number }[] = [];
  const fetchMock: typeof fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    calls.push(body);
    return calls.length === 1 ? Response.json({
      status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, output: [],
    }) : Response.json({ status: 'completed', output_text: answer('titre') });
  };
  const provider = createOllamaProvider({
    endpoint: 'http://localhost:1234/v1/responses', apiCompatible: true, analysisModel: 'vision',
    correctionMethod: 'generative', multimodalPrefixMode: 'sequential',
  }, fetchMock);
  const proposal = await gradeDiagramImages(provider, {
    rubric: { ...rubric, criteria: rubric.criteria.slice(0, 1) }, images, question, multimodalPrefixMode: 'sequential',
  }, true);
  expect(proposal.finalScore).toBe(1);
  expect(calls).toHaveLength(2);
  expect(calls[1]!.input).toEqual(calls[0]!.input);
  expect(calls[1]!.max_output_tokens).toBe(2 * calls[0]!.max_output_tokens);
});
