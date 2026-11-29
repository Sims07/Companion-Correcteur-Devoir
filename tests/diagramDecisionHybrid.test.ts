import { afterEach, expect, it, vi } from 'vitest';
import { decodeVisualChoice, probeVisualChoice } from '../src/shared/adapters/ai/visualChoiceTransport.ts';
import { createDecisionDiagramShortcut } from '../src/correction/ports/decisionDiagramShortcut.ts';
import { gradeDiagramImages } from '../src/correction/ports/gradeDiagramImages.ts';
import type { Rubric } from '../src/correction/domain/rubric.ts';
import type { GradingProvider } from '../src/correction/ports/aiProvider.ts';
import type { VisualChoiceProbe } from '../src/shared/ports/visualChoiceProbe.ts';
import { SCIENTIFIC_DIAGRAM_FIXTURE_RUBRIC as rubric } from '../src/evaluation/domain/scientificDiagramFixtures.ts';
import { summarizeDiagramDecisions } from '../src/evaluation/domain/scientificDiagramProtocol.ts';
import type { ModelEvaluationResultSnapshot } from '../src/evaluation/domain/modelEvaluation.ts';

const settings = { endpoint: 'http://localhost:1234/v1/responses', apiCompatible: true,
  analysisModel: 'qwen', correctionMethod: 'generative' as const, analysisTemperature: .1 };
const images = [{ mimeType: 'image/png', base64: 'cGl4ZWxz', fileName: 'schema.png' }];
const target = { key: 'p::s', criterionTitle: 'Parent', criterionDescription: 'Contexte', title: 'Attendu', description: 'Visible' };
const reply = (text: string, extra = {}) => ({ status: 'completed', output: [
  { type: 'message', content: [{ type: 'output_text', text, ...extra }] },
] });
afterEach(() => vi.unstubAllGlobals());

it.each(['A', 'B', 'C', 'D'])('lit %s sans logprobs ou avec des logprobs vides', letter => {
  expect(decodeVisualChoice(reply(' ' + letter + '\n')).letter).toBe(letter);
  expect(decodeVisualChoice(reply(letter, { logprobs: [] })).letter).toBe(letter);
});

it.each(['', 'A B', 'A.', 'a', '« B »', '{"answer":"C"}'])('rejette une réponse ambiguë %j', text => {
  expect(decodeVisualChoice(reply(text)).letter).toBeNull();
});

it('accepte une lettre complète à la limite, rejette les sorties interrompues, le thinking et les outils', () => {
  expect(decodeVisualChoice({ ...reply('D'), status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } }).letter).toBe('D');
  expect(decodeVisualChoice({ ...reply('D'), status: 'incomplete' }).letter).toBeNull();
  expect(decodeVisualChoice({ ...reply('D'), usage: { output_tokens_details: { reasoning_tokens: 1 } } }).letter).toBeNull();
  expect(decodeVisualChoice({ ...reply('D'), output: [{ type: 'function_call' }] }).letter).toBeNull();
});

it('envoie la photo et un seul token au modèle local avec les réglages compatibles', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json({
    ...reply('B'), usage: { input_tokens: 1289, output_tokens: 1, input_tokens_details: { cached_tokens: 1280 } },
  }));
  vi.stubGlobal('fetch', fetch);
  const signal = new AbortController().signal;
  await expect(probeVisualChoice(settings, images, target, 'Sujet', signal))
    .resolves.toEqual({ letter: 'B', inputTokens: 1289, outputTokens: 1, cachedTokens: 1280 });
  expect(fetch.mock.calls[0]?.[0]).toBe(settings.endpoint);
  const init = fetch.mock.calls[0]?.[1];
  expect(init).toMatchObject({ signal, redirect: 'error' });
  const body = JSON.parse(String(init?.body));
  expect(body).toMatchObject({ model: 'qwen', max_output_tokens: 1, store: false, temperature: .1, reasoning: { effort: 'none' } });
  expect(body).not.toHaveProperty('tools');
  expect(body).not.toHaveProperty('include');
  expect(body).not.toHaveProperty('top_logprobs');
  expect(body.input[0].content[0].image_url).toBe('data:image/png;base64,cGl4ZWxz');
  await expect(probeVisualChoice({ ...settings, endpoint: 'https://example.com/v1/responses' }, images, target, '', signal))
    .rejects.toThrow('locale');
  expect(fetch).toHaveBeenCalledTimes(1);
});

it.each([1, 2, 4, 8] as const)('route 19 attendus avec une concurrence maximale de %s', async level => {
  let active = 0, peak = 0, probes = 0;
  const firstGeneration = vi.fn();
  const letters = ['A', 'B', 'C', 'D', null] as const;
  async function inference() {
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setTimeout(resolve, 1));
    active--;
  }
  const probe: VisualChoiceProbe = async (_settings, receivedImages) => {
    expect(receivedImages).toEqual(images);
    const letter = letters[probes++ % letters.length]!;
    await inference();
    return { letter };
  };
  const generate: GradingProvider['generate'] = async request => {
    firstGeneration(probes);
    expect(request.question).toBe('Sujet');
    expect(request.images).toEqual(images);
    const criterion = (JSON.parse(request.rubric) as Rubric).criteria[0]!;
    const sub = criterion.subcriteria![0]!;
    await inference();
    return JSON.stringify({ criteria: [{ criterionId: criterion.id, points: 0, confidence: 'high', evidence: 'Attendu absent',
      subcriteria: [{ subcriterionId: sub.id, points: 0, evidence: 'Attendu absent' }] }] });
  };
  const createProvider = () => ({ id: 'test', generate });
  const trace = { decisions: {}, peakConcurrency: 0 };
  const shortcut = createDecisionDiagramShortcut(settings, images, 'Sujet', probe, trace);
  const proposal = await gradeDiagramImages(createProvider(), {
    rubric, images, question: 'Sujet', execution: { level, granularity: 'subcriterion', createProvider },
  }, true, undefined, true, shortcut);
  expect(probes).toBe(19);
  expect(peak).toBe(level);
  expect(firstGeneration).toHaveBeenCalledTimes(15);
  expect(firstGeneration.mock.calls[0]![0]).toBeLessThan(19);
  const leaves = proposal.criteria.flatMap(c => c.subcriteria ?? []);
  expect(leaves.filter(s => s.decisionSource === 'visual-choice')).toHaveLength(4);
  expect(leaves.filter(s => s.decisionSource === 'visual-choice').every(s =>
    s.points === s.maxPoints && s.diagramAssessment?.confidence === null && s.evidenceStatus === 'needs-review')).toBe(true);
  expect(leaves.filter(s => !s.decisionSource).every(s => s.points === 0)).toBe(true);
  expect(proposal.scoreIncomplete).toBeUndefined();
});

it('conserve 18 résultats et relance seulement l’attendu en échec', async () => {
  let failed = true;
  const probe = vi.fn<VisualChoiceProbe>(async (_settings, _images, target) => ({ letter: target.key === 'title::title-horizontal' ? 'D' : 'A' }));
  const generate: GradingProvider['generate'] = async request => {
    if (failed) throw new Error('Échec permanent');
    const criterion = (JSON.parse(request.rubric) as Rubric).criteria[0]!;
    const sub = criterion.subcriteria![0]!;
    return JSON.stringify({ criteria: [{ criterionId: criterion.id, points: 0, confidence: 'high', evidence: 'Incliné',
      subcriteria: [{ subcriterionId: sub.id, points: 0, evidence: 'Incliné' }] }] });
  };
  const createProvider = () => ({ id: 'test', generate });
  const input = { rubric, images, question: 'Sujet', execution: { level: 8 as const, granularity: 'subcriterion' as const, createProvider } };
  const shortcut = createDecisionDiagramShortcut(settings, images, 'Sujet', probe);
  const partial = await gradeDiagramImages(createProvider(), input, true, undefined, true, shortcut);
  expect(partial.scoreIncomplete).toBe(true);
  expect(partial.criteria.flatMap(c => c.subcriteria ?? []).filter(s => s.decisionSource === 'visual-choice')).toHaveLength(18);
  failed = false;
  probe.mockClear();
  const complete = await gradeDiagramImages(createProvider(), { ...input, previousCriteria: partial.criteria }, true, undefined, true, shortcut);
  expect(probe).toHaveBeenCalledTimes(1);
  expect(complete.scoreIncomplete).toBeUndefined();
});

it('honore l’annulation sans débuter une génération de repli', async () => {
  const controller = new AbortController();
  const shortcut = createDecisionDiagramShortcut(settings, images, '', async () => {
    controller.abort();
    throw new Error('Requête interrompue');
  });
  const generate = vi.fn<GradingProvider['generate']>();
  const createProvider = () => ({ id: 'test', generate });
  await expect(gradeDiagramImages(createProvider(), { rubric, images, question: 'Sujet', signal: controller.signal,
    execution: { level: 1, granularity: 'subcriterion', createProvider } }, true, undefined, true, shortcut)).rejects.toMatchObject({ name: 'AbortError' });
  expect(generate).not.toHaveBeenCalled();
});

it('mesure les faux positifs A exclusivement lorsque la référence existe', () => {
  const result = {
    status: 'success', analysisMs: 12,
    decisionHybrid: { peakConcurrency: 2, decisions: {
      'title::title-horizontal': { letter: 'A', fast: true, durationMs: 2, inputTokens: 8 },
      'title::title-subject': { letter: 'A', fast: true, durationMs: 4 },
    } },
  } as unknown as ModelEvaluationResultSnapshot;
  const summary = summarizeDiagramDecisions(result, rubric, { 'title::title-horizontal': 'absent' });
  expect(summary).toMatchObject({ falseA: 1, falseARate: 1, initialAccuracy: 0, requestCount: 2,
    meanDecisionMs: 3, medianDecisionMs: 3, avoidedGenerativeRequests: 2, peakActiveWorkers: 2 });
  expect(summary.confusion.B.A).toBe(1);
});

it('inspecte uniquement les replis avec une ambiguïté visuelle et respecte le budget partagé', async () => {
  const parent = rubric.criteria[0]!;
  const small = { ...rubric, criteria: [{ ...parent, maxPoints: 3, subcriteria: ['fast', 'certain', 'visual']
    .map(id => ({ id, title: id, description: 'Attendu', maxPoints: 1 })) }] };
  const generated: string[] = [];
  const inspected: string[] = [];
  const generate: GradingProvider['generate'] = async request => {
    const criterion = (JSON.parse(request.rubric) as Rubric).criteria[0]!;
    const sub = criterion.subcriteria![0]!;
    generated.push(sub.id);
    if (sub.id === 'visual') {
      const adaptive = request.diagramConversation?.adaptive;
      expect(adaptive?.copy.limit).toBe(1);
      expect(adaptive?.leaf.used).toBe(0);
      await adaptive?.enterInspection?.();
      inspected.push(sub.id);
    }
    return JSON.stringify({ criteria: [{ criterionId: criterion.id, points: 0, confidence: 'low', evidence: 'Indéterminé',
      questionForTeacher: sub.id === 'visual' ? 'Vérifier sur l’original' : '',
      subcriteria: [{ subcriterionId: sub.id, points: 0, evidence: 'Indéterminé' }] }] });
  };
  const createProvider = () => ({ id: 'test', generate });
  const shortcut = createDecisionDiagramShortcut(settings, images, '', async (_settings, _images, target) =>
    ({ letter: target.title === 'fast' ? 'A' : target.title === 'visual' ? 'D' : 'B' }));
  const proposal = await gradeDiagramImages(createProvider(), { rubric: small, images, question: '', smartZoomCopyBudget: 1,
    inspectionConcurrency: 1, execution: { level: 2, granularity: 'subcriterion', createProvider } }, true, undefined, true, shortcut);
  expect(generated.sort()).toEqual(['certain', 'visual']);
  expect(inspected).toEqual(['visual']);
  expect(proposal.questionsForTeacher).toContain('Vérifier sur l’original');
});

it('réutilise une décision de routage connue lors de la reprise générative', async () => {
  const criterion = rubric.criteria[0]!;
  const sub = criterion.subcriteria![0]!;
  const probe = vi.fn<VisualChoiceProbe>();
  const shortcut = createDecisionDiagramShortcut(settings, images, '', probe, {
    peakConcurrency: 1, decisions: { [criterion.id + '::' + sub.id]: { letter: 'D', fast: false, durationMs: 2 } },
  });
  await expect(shortcut({ ...criterion, maxPoints: sub.maxPoints, subcriteria: [sub] })).resolves.toBeNull();
  expect(probe).not.toHaveBeenCalled();
});
