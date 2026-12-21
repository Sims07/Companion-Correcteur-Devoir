import { expect, it, vi } from 'vitest';
import { gradeDiagramImages } from '../src/correction/ports/gradeDiagramImages.ts';
import { createGradingProvider } from '../src/correction/adapters/ai/gradingProvider.ts';
import type { GradingProvider } from '../src/correction/ports/aiProvider.ts';
import type { Rubric } from '../src/correction/domain/rubric.ts';

const rubric: Rubric = { title: 'Mitose', criteria: Array.from({ length: 4 }, (_, c) => ({
  id: 'c' + c, title: 'Critère ' + c, description: 'Contexte', maxPoints: 2.5,
  subcriteria: Array.from({ length: 5 }, (_, s) => ({ id: 's' + s, title: 'Attendu ' + s, description: 'Attendu', maxPoints: .5 })),
})) };
const images = [{ mimeType: 'image/png', base64: 'dGVzdA==', fileName: 'schema.png' }];
it('runs 20 isolated subcriteria with peak eight and restores the four original parents', async () => {
  let active = 0, peak = 0, calls = 0;
  const contexts = new Set<object>();
  const generate: GradingProvider['generate'] = async request => {
    const part = JSON.parse(request.rubric) as Rubric;
    expect(request.images).toEqual(images);
    expect(part.criteria).toHaveLength(1);
    const criterion = part.criteria[0]!;
    expect(criterion.subcriteria).toHaveLength(1);
    expect(request.diagramConversation?.responseId).toBeUndefined();
    contexts.add(request.diagramConversation!);
    calls++;
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setTimeout(resolve, 1));
    active--;
    return JSON.stringify({ criteria: [{ criterionId: criterion.id, points: .5, evidence: 'Visible',
      confidence: 'high', rationale: '', subcriteria: [{ subcriterionId: criterion.subcriteria![0]!.id, points: .5, evidence: 'Visible' }] }] });
  };
  const createProvider = () => ({ id: 'test', generate });
  const onCriterion = vi.fn();
  const result = await gradeDiagramImages(createProvider(), { rubric, images, question: 'Mitose', onCriterion,
    execution: { level: 8, granularity: 'subcriterion', createProvider } }, true);
  expect(calls).toBe(20);
  expect(peak).toBe(8);
  expect(contexts.size).toBe(20);
  expect(result.finalScore).toBe(10);
  expect(result.scoreIncomplete).toBeUndefined();
  expect(result.criteria.map(c => c.criterionId)).toEqual(rubric.criteria.map(c => c.id));
  expect(result.criteria.every(c => c.subcriteria?.length === 5)).toBe(true);
  expect(onCriterion.mock.calls.filter(call => call[2])).toHaveLength(4);
});

it('persists partial snapshots and resumes only the unresolved subcriterion', async () => {
  const small = { ...rubric, criteria: [{ ...rubric.criteria[0]!, maxPoints: 1, subcriteria: rubric.criteria[0]!.subcriteria!.slice(0, 2) }] };
  const seen: string[] = [];
  let fail = true;
  const generate: GradingProvider['generate'] = async request => {
    const c = (JSON.parse(request.rubric) as Rubric).criteria[0]!;
    const sub = c.subcriteria![0]!;
    seen.push(sub.id);
    if (fail && sub.id === 's1') throw new Error('Invalid permanent response');
    return JSON.stringify({ criteria: [{ criterionId: c.id, points: .5, confidence: 'high', evidence: 'Visible',
      subcriteria: [{ subcriterionId: sub.id, points: .5, evidence: 'Visible' }] }] });
  };
  const createProvider = () => ({ id: 'test', generate });
  const onSubcriterion = vi.fn();
  const input = { rubric: small, images, question: 'Mitose', onSubcriterion,
    execution: { level: 2 as const, granularity: 'subcriterion' as const, createProvider } };
  const partial = await gradeDiagramImages(createProvider(), input, true);
  expect(partial).toMatchObject({ scoreIncomplete: true, finalScore: .5 });
  expect(onSubcriterion).toHaveBeenCalledTimes(2);
  expect(partial.criteria[0]?.subcriteria?.[1]?.assessmentStatus).toBe('not-evaluated');
  fail = false; seen.length = 0;
  const complete = await gradeDiagramImages(createProvider(), { ...input, previousCriteria: partial.criteria }, true);
  expect(seen).toEqual(['s1']);
  expect(complete.finalScore).toBe(1);
  expect(complete.scoreIncomplete).toBeUndefined();
});

it('attend une génération de contrôle et suspend les nouveaux départs pendant la reprise LM Studio', async () => {
  vi.useFakeTimers();
  try {
    const settings = { endpoint: 'http://localhost:1234/v1/responses', apiCompatible: true,
      analysisModel: 'qwen-27b', correctionMethod: 'generative' as const };
    const small = { ...rubric, criteria: rubric.criteria.slice(0, 2) };
    const completions = new Map<string, number>();
    const departures: string[] = [];
    const probes: number[] = [];
    let recoverySuccessful = false;
    const fetchMock: typeof fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      expect(body.model).toBe('qwen-27b');
      const prompt = body.input[0].content.at(-1).text as string;
      const respond = (text: string) => Response.json({ id: 'resp_turn', status: 'completed', output_text: text });
      if (body.store === false) {
        expect(body.max_output_tokens).toBe(1);
        expect(body.input[0].content).toHaveLength(1);
        expect(body.reasoning).toEqual({ effort: 'none' });
        probes.push(Date.now());
        if (probes.length === 2) return new Response('Model does not exist.', { status: 500 });
        if (probes.length === 3) recoverySuccessful = true;
        return respond('OK');
      }
      const schema = JSON.parse(prompt.split('Réponds avec un JSON conforme à ce schéma :\n').at(-1)!);
      const id = Object.keys(schema.properties.criteria.properties)[0]!;
      const subcriteria = schema.properties.criteria.properties[id].properties.subcriteria.properties;
      const subId = Object.keys(subcriteria)[0]!;
      departures.push(id);
      expect(probes.length).toBeGreaterThanOrEqual(1);
      const count = (completions.get(id) ?? 0) + 1;
      completions.set(id, count);
      if (['task-0-0', 'task-0-1'].includes(id) && count === 1) {
        return Response.json({ error: { message: 'Model does not exist.' } }, { status: 500 });
      }
      if (departures.length > 8) expect(recoverySuccessful).toBe(true);
      return respond(JSON.stringify({ criteria: { [id]: { evidence: 'Visible', confidence: 'high',
        questionForTeacher: '', subcriteria: { [subId]: { points: .5, evidence: 'Visible' } } } } }));
    };
    const createProvider = () => createGradingProvider(settings, fetchMock);
    const pending = gradeDiagramImages(createProvider(), { rubric: small, images, question: 'Mitose',
      execution: { level: 8, granularity: 'subcriterion', createProvider } }, true);
    const result = pending.then(value => value, error => error);
    await vi.advanceTimersByTimeAsync(0);
    expect(departures).toHaveLength(8);
    expect(probes).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(probes).toHaveLength(2);
    expect(departures).toHaveLength(8);
    await vi.advanceTimersByTimeAsync(2000);
    expect(probes[2]! - probes[1]!).toBe(2000);
    expect(await result).toMatchObject({ finalScore: 5 });
    expect(probes).toHaveLength(3);
    expect([...completions.values()].sort()).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 2, 2]);
  } finally {
    vi.useRealTimers();
  }
});

it('annule la préparation du modèle sans démarrer de sous-critère', async () => {
  const abort = new AbortController();
  const generate = vi.fn<GradingProvider['generate']>();
  const probeDiagramModel = vi.fn(async (signal?: AbortSignal) => {
    expect(signal).toBe(abort.signal);
    throw new Error('HTTP 500');
  });
  const createProvider = () => ({ id: 'test', probeDiagramModel, generate });
  const result = gradeDiagramImages(createProvider(), { rubric, images, question: 'Mitose', signal: abort.signal,
    execution: { level: 8, granularity: 'subcriterion', createProvider } }, true);
  await Promise.resolve();
  abort.abort();
  await expect(result).rejects.toMatchObject({ name: 'AbortError' });
  expect(probeDiagramModel).toHaveBeenCalledTimes(1);
  expect(generate).not.toHaveBeenCalled();
});
