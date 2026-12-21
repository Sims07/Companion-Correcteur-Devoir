import { describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { evaluateUnits, resolveExecutionPlan, type ExecutionProfile, type EvaluationProvider } from '../src/ai-engine/api/profile.ts';
import { projectExecutionProfile } from '../src/ai-engine/api/legacyProfile.ts';
import { parseAiModelConfiguration } from '../src/shared/domain/aiModelProfiles.ts';
import { diagramExecutionPlan } from '../src/evaluation/application/diagramExecutionPlan.ts';

const model = { connectionId: 'local', model: 'one' };
const profile: ExecutionProfile = { version: 1, roles: { generation: model }, strategy: 'generative', scheduling: 'continuous',
  concurrency: 2, required: [], fallback: 'none', granularity: 'criterion' };
const units = ['a', 'b'].map((criterionId, criterionPosition) => ({ criterionId, criterionPosition, instruction: 'Lire', evidence: ['page-1'] }));
const proposed = { status: 'proposed', points: 2, evidence: ['page-1'], uncertainties: [] } as const;

describe('profils et frontières du moteur', () => {
  it('projette un ancien réglage sans écrire ni activer le décisionnel mémorisé', () => {
    const config = parseAiModelConfiguration(JSON.stringify({ endpoint: 'http://localhost:1234/api/v1/chat', apiCompatible: true, analysisModel: 'one', decisionModel: 'two', sharedResponsesLab: true}));
    const original = structuredClone(config);
    const operational = projectExecutionProfile(config, 'local', 4, 'correction');
    expect(resolveExecutionPlan(operational, false, () => ['generation']).primary.binding).toEqual(model);
    expect(operational.parameters?.sharedContext).toBeFalsy();
    expect(projectExecutionProfile(config, 'local', 4, 'laboratory').parameters?.sharedContext).toBe(true);
    const hybrid = projectExecutionProfile({ ...config, hybridVisualChoice: true }, 'local', 4, 'correction');
    expect(hybrid.roles.decision).toEqual(model);
    expect(hybrid.fallback).toBe('generate-on-abstention');
    expect(config).toEqual(original);
    expect(diagramExecutionPlan(config, 'direct-image-batch', false, 4)).toEqual({parallelLevel: 4, diagramGranularity: 'criterion'});
    expect(diagramExecutionPlan(config, undefined, false, 4)).toEqual({});
  });

  it('contrôle le rôle spécialisé et les capacités du repli avant le lancement', () => {
    const p = { ...profile, roles: { ...profile.roles, diagram: {connectionId: 'vision', model: 'image'} } };
    expect(resolveExecutionPlan(p, true, () => ['vision', 'generation']).primary.binding).toEqual(p.roles.diagram);
    expect(() => resolveExecutionPlan({...p, strategy: 'hybrid-choice', fallback: 'generate-on-abstention'}, true,
      () => ['vision', 'visual-choice'])).toThrow('generation');
    expect(() => resolveExecutionPlan({...p, parameters: {smartZoom: true}}, true, () => ['generation', 'vision'])).toThrow('zoom');
    expect(() => resolveExecutionPlan({...p, version: 2} as unknown as ExecutionProfile, false, () => [])).toThrow('Version');
  });

  it.each(['continuous', 'synchronized-waves'] as const)('conserve les résultats partiels et mesure chaque appel en %s', async scheduling => {
    const decision = { connectionId: 'other', model: 'fast' };
    const plan = resolveExecutionPlan({ ...profile, scheduling, strategy: 'hybrid-choice', roles: {generation: model, decision},
      fallback: 'generate-on-abstention' }, true, () => ['vision', 'generation', 'visual-choice']);
    const calls = vi.fn();
    const provider: EvaluationProvider = { async evaluate(unit, binding) {
      if (unit.criterionId === 'b') throw new Error('indisponible');
      return binding === decision ? {status: 'unassessed', reason: 'ambigu'} : proposed;
    } };
    const observed = vi.fn();
    expect(await evaluateUnits(plan, units, provider, observed, calls).completed).toEqual([proposed, {status: 'unassessed', reason: 'indisponible'}]);
    expect(observed).toHaveBeenCalledTimes(2);
    expect(calls.mock.calls.map(([call]) => call.kind).sort()).toEqual(['decision','decision','fallback']);
  });

  it('annule une réponse tardive avant de publier le résultat', async () => {
    const plan = resolveExecutionPlan(profile, false, () => ['generation']);
    let finish!: (value: typeof proposed) => void;
    let begin!: () => void;
    const wait = new Promise<typeof proposed>(resolve => { finish = resolve; });
    const started = new Promise<void>(resolve => { begin = resolve; });
    const observed = vi.fn();
    const run = evaluateUnits(plan, units, {evaluate: async () => { begin(); return wait; }}, observed);
    await started;
    run.cancel();
    finish(proposed);
    await expect(run.completed).rejects.toThrow();
    expect(observed).not.toHaveBeenCalled();
  });

  it('isole toutes les couches du moteur des UI et des deux domaines consommateurs', () => {
    const root = resolve('src/ai-engine');
    function inspect(dir: string) {
      for (const entry of readdirSync(dir, {withFileTypes: true})) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) { inspect(path); continue; }
        for (const [,specifier] of readFileSync(path, 'utf8').matchAll(/(?:from\s+|import\s*\(\s*|import\s*)['"]([^'"]+)['"]/g)) {
          const target = relative(resolve('src'), resolve(dirname(path), specifier!));
          expect(specifier, path).not.toMatch(/^react(?:\/|$)/);
          expect(target, path).not.toMatch(/^(?:shell|correction|evaluation)\/|(?:^|\/)ui\//);
        }
      }
    }
    inspect(root);
  });
});
