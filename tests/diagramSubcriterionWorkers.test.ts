import { expect, it, vi } from 'vitest';
import { gradeDiagramImages } from '../src/correction/ports/gradeDiagramImages.ts';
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
