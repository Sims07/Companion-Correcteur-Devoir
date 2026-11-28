import { expect, it } from 'vitest';
import { measureDiagramConcurrency, concurrencyBenchmarkRubric, diagramBenchmarkPlan } from '../src/evaluation/application/diagramConcurrencyBenchmark.ts';
import { SCIENTIFIC_DIAGRAM_FIXTURES } from '../src/evaluation/domain/scientificDiagramFixtures.ts';
import { diagramTargetKey } from '../src/evaluation/domain/scientificDiagramProtocol.ts';
import type { GradingProvider, Rubric } from '../src/correction/api/index.ts';

it.each([[4,4],[8,8],[12,16],[16,16]] as const)('mesure les 19 décisions avec %i workers et %i groupes', async (level, groups) => {
  const fixture = SCIENTIFIC_DIAGRAM_FIXTURES[0];
  const generate: GradingProvider['generate'] = async (request, _chunk, _stage, _transcription, diagnostic) => {
    const criterion = (JSON.parse(request.rubric) as Rubric).criteria[0];
    const parent = criterion.id.split('/group-')[0];
    const subcriteria = criterion.subcriteria!.map(sub => ({ subcriterionId:sub.id,
      points:fixture.referencePoints[diagramTargetKey(parent,sub.id)], evidence:'Observé' }));
    diagnostic?.({ stage:'analysis', kind:'model', model:'vision', raw:'', generatedTokens:10, elapsedMs:1 });
    return JSON.stringify({criteria:[{ criterionId:criterion.id, points:Math.round(subcriteria.reduce((a,s) => a+s.points,0)*100)/100,
      evidence:'Observé', confidence:'high', subcriteria }]});
  };
  const result = await measureDiagramConcurrency(fixture, [], level, () => ({id:'test', generate}),
    new AbortController().signal, () => {}, groups);
  expect(result.errors).toEqual([]);
  expect(result.peak).toBe(level);
  expect(result.exact).toBe(19);
  expect(result.measured).toBe(19);
  expect(result.tokensPerSecond).toBeGreaterThan(0);
});

it('conserve chaque décision et son poids dans 16 groupes distincts', () => {
  const original = concurrencyBenchmarkRubric(4);
  const split = concurrencyBenchmarkRubric(16);
  const targets = (rubric: typeof original) => rubric.criteria.flatMap(c =>
    (c.subcriteria ?? []).map(s => [diagramTargetKey(c.id.split('/group-')[0]!, s.id), s.maxPoints])).sort();
  expect(split.criteria).toHaveLength(16);
  expect(new Set(split.criteria.map(c => c.id)).size).toBe(16);
  expect(split.criteria.every(c => c.subcriteria!.length > 0)).toBe(true);
  expect(targets(split)).toEqual(targets(original));
  expect(split.criteria.reduce((sum,c) => sum+c.maxPoints,0)).toBeCloseTo(original.criteria.reduce((sum,c) => sum+c.maxPoints,0));
});

it('permet un test ciblé 12 ou 16 sans niveaux inférieurs ni calibration', () => {
  expect(diagramBenchmarkPlan(12,true)).toEqual({groups:16,levels:[12],warmup:false,calibrate:false});
  expect(diagramBenchmarkPlan(16,true)).toEqual({groups:16,levels:[16],warmup:false,calibrate:false});
  expect(diagramBenchmarkPlan(8,false)).toEqual({groups:8,levels:[1,2,4,8],warmup:true,calibrate:true});
  expect(diagramBenchmarkPlan(16,false)).toEqual({groups:16,levels:[1,2,4,8,12,16],warmup:true,calibrate:false});
});

it('mesure le moteur de correction réel sur 19 sous-critères indépendants', async () => {
  const fixture = SCIENTIFIC_DIAGRAM_FIXTURES[0];
  const original = concurrencyBenchmarkRubric(4);
  const generate: GradingProvider['generate'] = async request => {
    const criterion = (JSON.parse(request.rubric) as Rubric).criteria[0]!;
    const parent = original.criteria[Number(criterion.id.split('-')[1])]!;
    expect(criterion.subcriteria).toHaveLength(1);
    const sub = criterion.subcriteria![0]!;
    const points = fixture.referencePoints[diagramTargetKey(parent.id, sub.id)];
    await Promise.resolve();
    return JSON.stringify({ criteria: [{ criterionId: criterion.id, points, confidence: 'high', evidence: 'Observé',
      subcriteria: [{ subcriterionId: sub.id, points, evidence: 'Observé' }] }] });
  };
  const progress: number[] = [];
  const result = await measureDiagramConcurrency(fixture, [], 8, () => ({ id: 'test', generate }),
    new AbortController().signal, n => progress.push(n), 4, undefined, true);
  expect(result).toMatchObject({ groups: 19, granularity: 'subcriterion', peak: 8, measured: 19, exact: 19, errors: [] });
  expect(progress).toEqual(Array.from({ length: 19 }, (_, i) => i + 1));
});
