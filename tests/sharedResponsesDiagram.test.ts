import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import type { GradingModelSettings } from '../src/correction/ports/aiProvider.ts';
import { probeVisualChoice } from '../src/shared/adapters/ai/visualChoiceTransport.ts';
import { SCIENTIFIC_DIAGRAM_FIXTURES } from '../src/evaluation/domain/scientificDiagramFixtures.ts';
import { createGradingProvider } from '../src/correction/adapters/ai/gradingProvider.ts';
import { gradeDiagramImages } from '../src/correction/ports/gradeDiagramImages.ts';
import type { Rubric } from '../src/correction/domain/rubric.ts';
import { measureDiagramConcurrency, sharedHybridBenchmarkIssue, summarizeResponsesRounds } from '../src/evaluation/application/diagramConcurrencyBenchmark.ts';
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
const makeProvider = (fetchMock: typeof fetch, smartZoom = false) => () => createGradingProvider({
  endpoint, apiCompatible: true, analysisModel: 'vision', correctionMethod: 'generative', multimodalPrefixMode: 'parallel', smartZoom,
}, fetchMock);
const completed = (output_text: string, id?: string, usage?: object) => ({ status: 'completed', id, output_text, usage });

const readSchema = (prompt: string) => JSON.parse(prompt.split('Réponds avec un JSON conforme à ce schéma :\n').at(-1)!);

function answer(prompt: string) {
  const schema = readSchema(prompt);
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

it.each([[4, 'continuous'], [8, 'continuous'], [8, 'synchronized-waves']] as const)(
  'une mère suivie de 19 branches isolées à ×%i (%s), sur deux exécutions', async (level, callScheduling) => {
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
    expect(readSchema(content[0].text).properties.inspection).toBeUndefined();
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
    const waves: number[] = [];
    let peakWorkers = 0;
    const result = await gradeDiagramImages(createProvider(), {
      images, question, rubric, syntheticSharedContext: callScheduling === 'continuous',
      localSharedDiagramContext: callScheduling === 'synchronized-waves', callScheduling,
      onAiWave: wave => { if (wave.finishedAt !== undefined) waves.push(wave.calls.length); },
      onActiveDiagramWorkers: active => { peakWorkers = Math.max(peakWorkers, active); },
      execution: { level, granularity: 'subcriterion', createProvider },
      onResponsesRound: round => rounds.push(round),
    }, true);
    expect(result.finalScore).toBe(19);
    expect(peakWorkers).toBe(level);
    expect(waves).toEqual(callScheduling === 'synchronized-waves' ? [1, 8, 8, 3] : []);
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
    expect(parseAiModelConfiguration(JSON.stringify(raw)).sharedResponsesLab).toBe(true);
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
  await runSharedResponsesMicrotest(config, new AbortController().signal, () => {}, round => rounds.push(round), sendLmStudioZoomDiagramTurn,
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

it('le microtest hybride force le repli, puis vérifie une demande adaptative et le recadrage de sa branche', async () => {
  prepareHighResolutionImages();
  const { runSharedResponsesMicrotest } = await import('../src/evaluation/application/sharedResponsesMicrotest.ts');
  const config = parseAiModelConfiguration(JSON.stringify({ endpoint, apiCompatible: true, analysisModel: 'vision' }));
  const stages: string[] = [];
  const rounds: ResponsesRoundMetrics[] = [];
  const verdict = { criteria: { microtest: { evidence: 'ROUGE' } } };
  const probe = vi.fn(async (_settings, _images, _target, _context, _signal, shared) => {
    expect(shared.parent.responseId).toBe('resp_parent');
    return { letter: _target.description.includes('réponds A') ? 'A' as const : 'D' as const };
  });
  await runSharedResponsesMicrotest(config, new AbortController().signal, stage => stages.push(stage), round => rounds.push(round), sendLmStudioZoomDiagramTurn,
    async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      const prompt = body.input[0].content?.at(-1)?.text ?? '';
      const previous = body.previous_response_id;
      if (!previous) return Response.json(completed('OK', 'resp_parent'));
      if (previous === 'resp_provisional') {
        expect(body.tools[0].name).toBe('inspect_region');
        return Response.json(cropBody('resp_microtool'));
      }
      if (previous === 'resp_microtool') {
        expect(body.input[1].content[1].type).toBe('input_image');
        return Response.json(completed(JSON.stringify(verdict), 'resp_microfinal'));
      }
      expect(previous).toBe('resp_parent');
      if (prompt.includes('Microtest forcé')) {
        expect(body.tools).toBeUndefined();
        expect(readSchema(prompt).properties.inspection).toBeDefined();
        return Response.json(completed(JSON.stringify({ ...verdict, inspection }), 'resp_provisional'));
      }
      return Response.json(completed(prompt.includes('ce marqueur') ? 'OBSERVATION ROUGE ' + prompt.split(' ').at(-1) : 'BLEU'));
    }, { config, probe });
  expect(probe).toHaveBeenCalledTimes(2);
  expect(stages.at(-1)).toContain('repli génératif');
  expect(rounds.at(-1)).toMatchObject({ role: 'continuation', crops: 1, status: 200 });
});

function setupHybrid(options: {
  letter: (index: number) => string;
  generationModel?: string;
  repair?: boolean;
  lost?: boolean;
  abortDuring?: 'decision' | 'generation';
  intercept?: (call: { model: string; kind: string; prompt: string }) => Promise<Response | undefined>;
}) {
  prepareImages();
  const decision: GradingModelSettings = { endpoint, apiCompatible: true, analysisModel: 'vision',
    correctionMethod: 'generative', multimodalPrefixMode: 'parallel' };
  const generation = { ...decision, analysisModel: options.generationModel ?? 'vision' };
  const abort = new AbortController();
  const parents = new Map<string, string>();
  const requests: { model: string; previous?: string; kind: string; images: number }[] = [];
  let peak = 0, active = 0, choices = 0, damaged = false;
  const usage = { input_tokens: 100, output_tokens: 1, input_tokens_details: { cached_tokens: 0 } };
  const fetchMock: typeof fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    const items = body.input[0].content;
    const prompt = items.at(-1).text as string;
    const kind = body.store && !body.previous_response_id ? 'parent' : body.max_output_tokens === 1 ? 'decision' : 'generation';
    requests.push({ model: body.model, previous: body.previous_response_id, kind,
      images: items.filter((item: {type: string}) => item.type === 'input_image').length });
    const id = 'resp_' + requests.length + '_' + body.model;
    peak = Math.max(peak, ++active);
    try {
      await new Promise(resolve => setTimeout(resolve, 1));
      if (options.abortDuring === kind) abort.abort();
      init?.signal?.throwIfAborted();
      expect(body.tools).toBeUndefined();
      const overridden = await options.intercept?.({ model: body.model, kind, prompt });
      if (overridden) return overridden;
      if (kind === 'parent') {
        parents.set(body.model, id);
        return Response.json(completed('OK', id, usage));
      }
      expect(items).toHaveLength(1);
      if (options.lost && body.previous_response_id === 'resp_1_vision') {
        return Response.json({ error: { message: 'previous_response_id expired' } }, { status: 404 });
      }
      expect(body.previous_response_id).toBe(parents.get(body.model));
      if (kind === 'decision') {
        expect(prompt).toContain('Réponds par une seule lettre');
        expect(body.reasoning.effort).toBe('none');
        return Response.json(completed(options.letter(choices++), 'resp_unused_decision', usage));
      }
      expect(prompt).not.toContain('Réponds par une seule lettre');
      if (options.repair && !damaged) {
        damaged = true;
        return Response.json(completed('{', undefined, usage));
      }
      const schema = JSON.parse(prompt.split('Réponds avec un JSON conforme à ce schéma :\n').at(-1)!);
      const criteria = schema.properties.criteria.properties;
      const idCriterion = Object.keys(criteria)[0]!;
      const leaves = criteria[idCriterion].properties.subcriteria.properties;
      const subcriteria = Object.fromEntries(Object.entries(leaves).map(([key, leaf]) => [key, {
        points: 0, evidence: 'Non observé', ...((leaf as { properties: { observations?: unknown } }).properties.observations
          ? { observations: { underlined: false, framed: false, uppercase: false } } : {}),
      }]));
      return Response.json(completed(JSON.stringify({
        criteria: { [idCriterion]: { evidence: 'Non observé', confidence: 'high', questionForTeacher: '', subcriteria } },
      }), id, usage));
    } finally { active--; }
  };
  vi.stubGlobal('fetch', fetchMock);
  return { abort, requests, getPeak: () => peak, createProvider: (smartZoom = false) => createGradingProvider({ ...generation, smartZoom }, fetchMock),
    hybrid: { decision, generation, createDecisionProvider: () => createGradingProvider(decision, fetchMock), probe: probeVisualChoice } };
}

function measureHybrid(run: ReturnType<typeof setupHybrid>, zoom = false) {
  return measureDiagramConcurrency(SCIENTIFIC_DIAGRAM_FIXTURES[0]!, images, 8, () => run.createProvider(zoom),
    run.abort.signal, () => {}, 4, undefined, true, 'shared-parent-parallel', zoom, undefined, undefined, run.hybrid);
}

it('exécute les 19 décisions à ×8 avec une seule image, puis mesure les replis et la réparation', async () => {
  const run = setupHybrid({ letter: index => ['D', 'incorrect', 'D', 'B', 'C'][index] ?? 'A', repair: true });
  const sample = await measureHybrid(run);
  expect(sample).toMatchObject({ measured: 19, level: 8, peak: 8, errors: [], prefixExperiment: {
    successful: true, execution: { requestedMethod: 'hybrid-choice', effectiveMethod: 'hybrid-choice',
      decisionContext: 'shared-parent', generationContext: 'shared-parent', contextCreations: 1, contextRebuilds: 0 },
    hybrid: { eligible: 19, decisionCalls: 19, accepted: 14, invalid: 1, indeterminate: 2, fallbacks: 5,
      fallbackReasons: { ineligible: 0, requiresJustification: 2, invalid: 1, indeterminate: 2 }, repairCalls: 1, unassessed: 0,
      byCall: { decision: { generatedTokens: 19, cachedPromptTokens: 0 }, generation: { requests: 5 }, repair: { requests: 1 } } },
    responses: { requests: 26, originalImages: 1 },
  } });
  expect(Object.values(sample.prefixExperiment!.observedPoints).filter(points => points === 0)).toHaveLength(5);
  expect(run.getPeak()).toBe(8);
  expect(new Set(run.requests.slice(1).map(request => request.previous))).toEqual(new Set(['resp_1_vision']));
});

it('décale les replis et la réparation de leurs branches à des vagues ultérieures', async () => {
  const run = setupHybrid({ letter: index => index === 0 ? 'D' : 'A', repair: true, generationModel: 'vision-long' });
  const result = await measureDiagramConcurrency(SCIENTIFIC_DIAGRAM_FIXTURES[0]!, images, 8, () => run.createProvider(),
    run.abort.signal, () => {}, 4, undefined, true, 'shared-parent-parallel', false, undefined, undefined, run.hybrid,
    false, { mode: 'synchronized-waves', repetition: 1 });
  expect(result.prefixExperiment?.successful).toBe(true);
  expect(result.scheduling?.waves.map(wave => wave.calls.map(call => call.kind))).toEqual([
    ['parent'],
    Array(8).fill('decision'),
    ['parent'],
    ['fallback', ...Array(7).fill('decision')],
    ['repair', ...Array(4).fill('decision')],
  ]);
  expect(result.scheduling?.metrics).toMatchObject({ cacheRate: 0, imageCount: 2, repairs: 1 });
  expect(result.scheduling?.criterionQuality?.map(criterion => criterion.measured)).toEqual([6, 6, 3, 4]);
  expect(result.scheduling?.finalScoreDeviation).toEqual(result.prefixExperiment?.finalScoreDeviation);
  const fallback = result.scheduling?.calls.find(call => call.kind === 'fallback');
  const repair = result.scheduling?.calls.find(call => call.kind === 'repair');
  expect(repair?.scope).toEqual(fallback?.scope);
  expect(repair?.contextId).toBe(fallback?.contextId);
  expect(run.getPeak()).toBe(8);
});

it.each([false, true])('isole la mère générative du second modèle et la crée au premier repli (%s)', async fallback => {
  const run = setupHybrid({ letter: () => fallback ? 'D' : 'A', generationModel: 'vision-long' });
  const row = await measureHybrid(run);
  expect(row.prefixExperiment?.successful).toBe(true);
  expect(row.prefixExperiment?.execution?.generationContext).toBe(fallback ? 'shared-parent' : 'unused');
  expect(row.prefixExperiment?.hybrid).toMatchObject({ decisionCalls: 19, accepted: fallback ? 0 : 19, fallbacks: fallback ? 19 : 0 });
  expect(run.requests.filter(request => request.kind === 'parent').map(request => request.model))
    .toEqual(fallback ? ['vision', 'vision-long'] : ['vision']);
  expect(run.requests.reduce((sum, request) => sum + request.images, 0)).toBe(fallback ? 2 : 1);
  if (fallback) expect(run.requests.findIndex(request => request.model === 'vision-long')).toBeGreaterThan(1);
  expect(run.getPeak()).toBe(8);
});

it('ouvre le contrat adaptatif sur le seul modèle de repli, sans zoomer les décisions acceptées', async () => {
  const run = setupHybrid({
    letter: index => index < 3 ? 'D' : 'A',
    generationModel: 'vision-long',
    intercept: async ({ model, kind, prompt }) => {
      if (kind !== 'generation') return;
      expect(model).toBe('vision-long');
      expect(readSchema(prompt).properties.inspection).toBeDefined();
      return undefined;
    },
  });
  const row = await measureHybrid(run, true);
  expect(row.prefixExperiment).toMatchObject({
    successful: true,
    execution: { zoomEnabled: true, inspectionConcurrency: 2, contextCreations: 2 },
    hybrid: { decisionCalls: 19, accepted: 16, fallbacks: 3 },
    responses: { requests: 24, originalImages: 2, crops: 0 },
  });
  expect(run.getPeak()).toBe(8);
});

it('reconstruit une seule fois la mère perdue par plusieurs décisions en vol', async () => {
  const run = setupHybrid({ letter: () => 'A', lost: true });
  const row = await measureHybrid(run);
  expect(row.prefixExperiment).toMatchObject({ successful: true, execution: { contextCreations: 1, contextRebuilds: 1 },
    hybrid: { eligible: 19, decisionCalls: 27, accepted: 19, decisionContextErrors: 8, invalid: 0, indeterminate: 0, fallbacks: 0 } });
  expect(run.getPeak()).toBe(8);
});

it('conserve le slot si la dernière tentative déclenche la reconstruction du second modèle', async () => {
  let unblock!: () => void;
  const blocked = new Promise<void>(resolve => { unblock = resolve; });
  let generativeParents = 0, retried = 0;
  let failingPrompt: string | undefined;
  const run = setupHybrid({
    generationModel: 'vision-long',
    letter: index => index < 8 ? 'D' : 'A',
    intercept: async ({ model, kind, prompt }) => {
      if (kind === 'parent' && model === 'vision-long' && ++generativeParents === 2) await blocked;
      if (kind !== 'generation') return;
      failingPrompt ??= prompt;
      if (prompt !== failingPrompt) {
        await blocked;
        return;
      }
      return ++retried <= 2 ? new Response(null, { status: 503 }) :
        Response.json({ error: { message: 'previous_response_id expired' } }, { status: 404 });
    },
  });
  const result = measureHybrid(run);
  try {
    await vi.waitFor(() => expect(generativeParents).toBe(2), { timeout: 3000 });
    expect(run.requests.filter(request => request.kind === 'decision')).toHaveLength(8);
  } finally {
    unblock();
    const row = await result;
    expect(row.measured).toBe(18);
    expect(run.getPeak()).toBe(8);
  }
});

it.each(['decision', 'generation'] as const)('annule les branches pendant la phase %s', async abortDuring => {
  const run = setupHybrid({ letter: () => 'D', abortDuring });
  await expect(measureHybrid(run)).rejects.toMatchObject({ name: 'AbortError' });
  expect(run.requests.filter(request => request.kind === 'generation')).toHaveLength(abortDuring === 'generation' ? 8 : 0);
});

it('garde les décisions déjà validées de la copie interrompue quand le laboratoire demande un export partiel', async () => {
  const run = setupHybrid({ letter: () => 'A' });
  const sample = await measureDiagramConcurrency(SCIENTIFIC_DIAGRAM_FIXTURES[0]!, images, 1, run.createProvider,
    run.abort.signal, completed => { if (completed === 3) run.abort.abort(); },
    4, undefined, true, 'shared-parent-parallel', false, undefined, undefined, run.hybrid, true);
  expect(sample).toMatchObject({ measured: 3, prefixExperiment: {
    cancelled: true, successful: false, finalScoreDeviation: null, hybrid: { accepted: 3, unassessed: 16 },
  } });
  expect(Object.values(sample.prefixExperiment!.observedPoints).filter(points => points !== null)).toHaveLength(3);
});

it('rejette un modèle décisionnel incompatible avant toute requête', async () => {
  const run = setupHybrid({ letter: () => 'A' });
  const chat = 'http://localhost:1234/api/v1/chat';
  const incompatible = { ...run, hybrid: { ...run.hybrid, decision: { ...run.hybrid.decision, endpoint: chat } } };
  await expect(measureHybrid(incompatible)).rejects.toThrow('Responses locales');
  expect(run.requests).toHaveLength(0);
  const profile = parseAiModelConfiguration(JSON.stringify({ ...run.hybrid.decision, hybridVisualChoice: true }));
  expect(sharedHybridBenchmarkIssue(profile)).toBeUndefined();
  expect(sharedHybridBenchmarkIssue({ ...profile, endpoint: chat })).toContain('Responses');
});

const highResolution = readFileSync(new URL('./fixtures/adaptive-zoom-synthetic.png', import.meta.url));
const highResolutionImages = [{ ...images[0]!, base64: highResolution.toString('base64') }];
const inspection = { kind: 'visual', detail: 'Pointe', reason: 'Petit détail', zone: 'En haut', verify: 'Cible' };
const cropBody = (id: string) => ({ id, status: 'completed', output: [{
  type: 'function_call', name: 'inspect_region', call_id: id,
  arguments: JSON.stringify({ page: 1, x: .1, y: .1, width: .2, height: .2 }),
}] });

function prepareHighResolutionImages() {
  const drawImage = vi.fn();
  vi.stubGlobal('createImageBitmap', async () => ({
    width: highResolution.readUInt32BE(16), height: highResolution.readUInt32BE(20), close() {},
  }));
  vi.stubGlobal('document', { createElement: () => ({
    getContext: () => ({ drawImage, fillRect() {} }),
    toDataURL: (type: string) => 'data:' + type + ';base64,' + (type === 'image/png' ? 'Y3JvcA==' : 'Z2xvYmFs'),
  }) });
  return drawImage;
}

function zoomCampaign(createProvider: ReturnType<typeof makeProvider>, overrides: Partial<Parameters<typeof gradeDiagramImages>[1]> = {}) {
  return gradeDiagramImages(createProvider(), {
    images: highResolutionImages, question, rubric, syntheticSharedContext: true,
    execution: { level: 8, granularity: 'subcriterion', createProvider },
    ...overrides,
  }, true, undefined, true);
}

it('inspecte les branches différées à ×8, isole les images et répare les notes sur la bonne branche', async () => {
  const draw = prepareHighResolutionImages();
  const rounds: ResponsesRoundMetrics[] = [];
  const initial = new Set<string>();
  const answerByLeaf = new Map<string, string>();
  const inspected: string[] = [];
  let releaseCrops!: () => void;
  const bothCrops = new Promise<void>(resolve => { releaseCrops = resolve; });
  let releaseLastInspection!: () => void;
  const deferLastInspection = new Promise<void>(resolve => { releaseLastInspection = resolve; });
  let active = 0, peak = 0, invalidRetried = 0;
  const createProvider = makeProvider(async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    const ref = body.previous_response_id;
    const prompt = body.input[0].content?.at(-1)?.text;
    if (!ref) {
      expect(body.input[0].content.filter((entry: { type: string }) => entry.type === 'input_image')).toEqual([
        { type: 'input_image', image_url: 'data:image/jpeg;base64,Z2xvYmFs' },
      ]);
      return Response.json(completed('OK', 'resp_parent'));
    }
    if (ref === 'resp_parent') {
      expect(body.input[0].content).toHaveLength(1);
      expect(body.store).toBe(true);
      expect(body.tools).toBeUndefined();
      const schema = readSchema(prompt);
      expect(schema.properties.inspection).toBeDefined();
      expect(schema.required).toEqual(['criteria']);
      const response = JSON.parse(answer(prompt));
      const criterion = Object.values(response.criteria)[0] as { subcriteria: Record<string, { points: number }>; questionForTeacher: string };
      const [leaf] = Object.keys(criterion.subcriteria) as [string];
      if (leaf === 'leaf-4') criterion.questionForTeacher = 'Quelle convention de titre appliquer ?';
      const raw = JSON.stringify(response);
      answerByLeaf.set(leaf, raw);
      peak = Math.max(peak, ++active);
      await new Promise(resolve => setTimeout(resolve, 1));
      if (leaf === 'leaf-18') releaseLastInspection();
      if (leaf === 'leaf-2') await deferLastInspection;
      active--;
      if (leaf === 'leaf-3' && initial.has(leaf)) {
        expect(prompt).toContain('[diagram-output:inspection]');
        invalidRetried++;
        return Response.json(completed(raw, 'resp_repaired_invalid'));
      }
      initial.add(leaf);
      if (['leaf-0', 'leaf-1', 'leaf-2', 'leaf-3'].includes(leaf)) {
        const provisional = JSON.stringify({ ...response, inspection: leaf === 'leaf-3' ? { ...inspection, verify: ' ' } : inspection });
        return Response.json(completed(leaf === 'leaf-0' ? provisional.slice(0, -1) : provisional, 'resp_child_' + leaf));
      }
      return Response.json(completed(raw, 'resp_child_' + leaf));
    }
    const leaf = ref.match(/leaf-\d+/)?.[0]!;
    expect(initial.size).toBe(19);
    expect(leaf).toMatch(/^leaf-[012]$/);
    const final = answerByLeaf.get(leaf)!;
    if (ref === 'resp_child_' + leaf) {
      expect(readSchema(prompt).properties.inspection).toBeUndefined();
      if (leaf === 'leaf-2') {
        expect(body.tools).toBeUndefined();
        return Response.json(completed(final.replace('"questionForTeacher":""', '"questionForTeacher":"La pointe est-elle visible ?"'), 'resp_budget'));
      }
      expect(body.tools[0].name).toBe('inspect_region');
      return Response.json(cropBody('resp_tool_' + leaf));
    }
    if (ref === 'resp_tool_' + leaf) {
      expect(body.input[0]).toMatchObject({ type: 'function_call_output', call_id: ref });
      expect(body.input[1].content[1]).toEqual({ type: 'input_image', image_url: 'data:image/png;base64,Y3JvcA==' });
      inspected.push(leaf);
      if (inspected.length === 2) releaseCrops();
      await bothCrops;
      const raw = leaf === 'leaf-0' ? final.replace('"points":1', '"points":3').slice(0, -1) : final;
      return Response.json(completed(raw, 'resp_final_' + leaf));
    }
    expect(ref).toBe('resp_final_leaf-0');
    expect(body.tools).toBeUndefined();
    expect(body.input[0].content).toHaveLength(1);
    expect(readSchema(prompt).required).toEqual(['points', 'evidence']);
    return Response.json(completed('{"points":1,"evidence":"Cible visible sur le recadrage"}'));
  }, true);
  const result = await zoomCampaign(createProvider, { smartZoomCopyBudget: 2, onResponsesRound: round => rounds.push(round) });
  expect(initial.size).toBe(19);
  expect(peak).toBe(8);
  expect(invalidRetried).toBe(1);
  expect(inspected.sort()).toEqual(['leaf-0', 'leaf-1']);
  expect(draw.mock.calls.filter(args => args.length === 9)).toHaveLength(2);
  expect(summarizeResponsesRounds(rounds)).toMatchObject({ originalImages: 1, crops: 2 });
  expect(result.finalScore).toBe(19);
  expect(JSON.stringify(result)).not.toContain('"inspection":');
  expect(JSON.stringify(result)).toContain('La pointe est-elle visible ?');
});

it('planifie une inspection et le recadrage dans deux vagues postérieures à la réponse provisoire', async () => {
  prepareHighResolutionImages();
  let provisional = '';
  const waves: import('../src/shared/domain/aiCallScheduling.ts').AiWave[] = [];
  const createProvider = makeProvider(async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    const ref = body.previous_response_id;
    if (!ref) return Response.json(completed('OK', 'resp_parent'));
    if (ref === 'resp_child') return Response.json(cropBody('resp_tool'));
    if (ref === 'resp_tool') {
      expect(body.input[1].content[1].image_url).toBe('data:image/png;base64,Y3JvcA==');
      return Response.json(completed(provisional, 'resp_crop'));
    }
    const raw = answer(body.input[0].content.at(-1).text);
    if (raw.includes('"leaf-0"')) {
      provisional = raw;
      return Response.json(completed(JSON.stringify({ ...JSON.parse(raw), inspection }), 'resp_child'));
    }
    return Response.json(completed(raw, 'resp_independent_child'));
  }, true);
  const result = await zoomCampaign(createProvider, { callScheduling: 'synchronized-waves',
    onAiWave: wave => { if (wave.finishedAt !== undefined) waves.push(wave); } });
  expect(result.finalScore).toBe(19);
  const firstCall = waves[1]?.calls[0];
  expect(firstCall).toMatchObject({ kind: 'generation', scope: { subcriterionId: 'leaf-0' } });
  expect(waves[2]?.calls[0]).toMatchObject({ kind: 'zoom', scope: firstCall?.scope, contextId: 'resp_child', images: 0 });
  expect(waves[3]?.calls[0]).toMatchObject({ kind: 'zoom', scope: firstCall?.scope, contextId: 'resp_tool', images: 1 });
});

it.each(['contexte expiré', 'annulation'] as const)('libère la file d’inspection après %s', async scenario => {
  prepareHighResolutionImages();
  const abort = new AbortController();
  const rounds: ResponsesRoundMetrics[] = [];
  let parents = 0;
  const createProvider = makeProvider(async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    const ref = body.previous_response_id;
    if (!ref) return Response.json(completed('OK', 'resp_parent' + ++parents));
    if (ref === 'resp_zoom_request') {
      if (scenario === 'annulation') {
        abort.abort();
        init?.signal?.throwIfAborted();
      }
      return Response.json({ error: { message: 'previous_response_id expired' } }, { status: 404 });
    }
    const raw = answer(body.input[0].content.at(-1).text);
    if (ref === 'resp_parent1' && raw.includes('"leaf-0"')) {
      return Response.json(completed(JSON.stringify({ ...JSON.parse(raw), inspection }), 'resp_zoom_request'));
    }
    return Response.json(completed(raw, 'resp_' + ref + '_' + raw.match(/leaf-\d+/)?.[0]));
  }, true);
  const task = zoomCampaign(createProvider, { signal: abort.signal, onResponsesRound: round => rounds.push(round) });
  if (scenario === 'annulation') {
    await expect(task).rejects.toMatchObject({ name: 'AbortError' });
    expect(parents).toBe(1);
  } else {
    await expect(task).resolves.toMatchObject({ finalScore: 19 });
    expect(parents).toBe(2);
    expect(summarizeResponsesRounds(rounds).originalImages).toBe(2);
  }
});
