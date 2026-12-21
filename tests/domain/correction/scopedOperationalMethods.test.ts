import { describe, expect, it } from 'vitest';
import type { ExecutionProfile } from '../../../src/ai-engine/api/profile.ts';
import { adoptExecutionProfile, previousMethod, selectStandardMethod } from '../../../src/correction/application/adoptExecutionProfile.ts';
import { describeExecution, hasAdoptedDiagramStrategy, migrateMethodAssignments, resolveOperationalExecution,
  type OperationalConfiguration } from '../../../src/correction/domain/operationalConfiguration.ts';

const primary = { provider: 'compatible' as const, model: 'texte', address: 'http://localhost:11434', token: 'secret-texte' };
const diagram = { model: 'schéma', connection: { provider: 'lmstudio' as const, address: 'https://mini.local/v1/responses', token: 'secret-graphique' } };
const configuration: OperationalConfiguration = { primary, diagram, adopted: [] };
const textBinding = { connectionId: 'primary', model: 'texte' };
const visualBinding = { connectionId: 'primary', model: 'schéma' };
const text: ExecutionProfile = { version: 1, validatedWorkload: 'standard', validatedTransport: 'openai',
  strategy: 'generative', scheduling: 'continuous', concurrency: 2, granularity: 'criterion',
  roles: { generation: textBinding }, required: [], fallback: 'none', parameters: { thinking: false, temperature: 0.3 } };
const visual: ExecutionProfile = { ...text, validatedWorkload: 'diagram', validatedTransport: 'lmstudio-responses',
  strategy: 'hybrid-logprobs', scheduling: 'synchronized-waves', concurrency: 8, granularity: 'subcriterion',
  roles: { generation: visualBinding, diagram: visualBinding, decision: visualBinding },
  required: [], fallback: 'generate-on-abstention', parameters: { smartZoom: true, zoomBudget: 6, smartZoomCopyBudget: 3,
    historicalZoom: true, independentDiagramContext: true, reviewDiagramFacts: false, inspectionConcurrency: 2, thinking: false } };
const b = { revision: 'bio', profile: text };
const d = { revision: 'sci', profile: visual };
const withBoth = () => adoptExecutionProfile(adoptExecutionProfile(configuration,b,{}),d,{});

describe('method selection by correction category', () => {
  it('resolves two different models and protocols without mixing their settings', () => {
    const settings = withBoth();
    const run = resolveOperationalExecution(settings, {}, 'mixed');
    expect(run.methods).toMatchObject({ workload: 'mixed', standard: { revision: 'bio' }, diagram: { revision: 'sci' } });
    expect(run.standard).toMatchObject({ analysisModel: 'texte', criterionConcurrency: 2, analysisTemperature: .3,
      endpoint: primary.address, thinking: false, hybridVisualLogprobs: false });
    expect(run.diagram).toMatchObject({ analysisModel: 'schéma', endpoint: diagram.connection.address, criterionConcurrency: 8,
      hybridVisualLogprobs: true, callScheduling: 'synchronized-waves', diagramGranularity: 'subcriterion', inspectionConcurrency: 2,
      smartZoomBudget: 6, smartZoomCopyBudget: 3, historicalZoom: true, independentDiagramContext: true, reviewDiagramFacts: false });
    expect(hasAdoptedDiagramStrategy(run)).toBe(true);
    expect(hasAdoptedDiagramStrategy(resolveOperationalExecution(settings, {}, 'standard'))).toBe(false);
    expect(JSON.stringify(describeExecution(run))).not.toContain('secret');
  });

  it('handles explicit mixed evaluations ahead of specialist routing and never invents them', () => {
    const local = { ...configuration, diagram: undefined };
    const mixed = { revision: 'both', profile: { ...text, validatedWorkload: 'mixed' as const,
      roles: { generation: textBinding, diagram: textBinding, transcription: textBinding } } };
    const run = resolveOperationalExecution(adoptExecutionProfile(local,mixed,{}), {}, 'mixed');
    expect(run.methods?.mixed?.revision).toBe('both');
    expect(run.methods?.diagram).toBeUndefined();
    expect(hasAdoptedDiagramStrategy(run)).toBe(true);
    const fallback = resolveOperationalExecution(adoptExecutionProfile(local,mixed,{}), {}, 'mixed', new Map());
    expect(fallback.methods?.mixed?.fallback?.requestedRevision).toBe('both');
    expect(fallback.methods?.standard?.revision).toBe('standard-v1');
  });

  it('does not replace a compatible assignment on failed activation; use Standard if revoked or unavailable', () => {
    const settings = withBoth();
    const missing = { ...b, revision: 'absent', profile: { ...text, roles: { generation: { ...textBinding, model: 'absent' } } } };
    expect(() => adoptExecutionProfile(settings,missing,{})).toThrow('absent');
    expect(resolveOperationalExecution(settings,{},'standard').revision).toBe('bio');
    const mixed = resolveOperationalExecution(settings, {}, 'mixed', new Map([['bio',false],['sci',true]]));
    expect(mixed.methods?.standard?.fallback).toMatchObject({ requestedRevision: 'bio', reason: expect.stringMatching(/retirée/) });
    expect(mixed.methods?.diagram?.revision).toBe('sci');
    expect(() => adoptExecutionProfile({ ...settings, diagram: { ...diagram, connection: { ...diagram.connection,
      address: 'https://public-server.example.com/v1/responses' } } },d,{})).toThrow(/adresse locale/);
  });

  it('preserves snapshots and rolls back only the selected category', () => {
    const settings = withBoth();
    const second = { revision: 'bio-v2', profile: { ...text, concurrency: 4 as const } };
    const changed = adoptExecutionProfile(settings,second,{});
    const snapshot = resolveOperationalExecution(changed, {}, 'mixed');
    const standard = selectStandardMethod(changed,'standard');
    expect(resolveOperationalExecution(standard, {}, 'mixed').methods).toMatchObject({ standard: { revision:'standard-v1' }, diagram: { revision:'sci' } });
    const earlier = previousMethod(changed, 'standard', {}, new Map([['bio',true],['bio-v2',true]]));
    expect(resolveOperationalExecution(earlier, {}, 'mixed').methods).toMatchObject({ standard: { revision:'bio' }, diagram: { revision:'sci' } });
    expect(snapshot.standard.criterionConcurrency).toBe(4);
  });

  it('migrates only validated categories and keeps an ambiguous historical configuration verbatim', () => {
    const old = { ...configuration, adopted: [b,d,{revision:'legacy',profile:{ ...text, validatedWorkload:undefined }}] };
    const migrated = migrateMethodAssignments(old);
    expect(migrated.assignments).toEqual({ standard:[b], diagram:[d] });
    expect(migrated.adopted).toEqual(old.adopted);
    expect(migrateMethodAssignments(migrated)).toEqual(migrated);
    expect(migrateMethodAssignments({ ...old, assignments:{ standard:[] } }).assignments?.standard).toEqual([]);
  });
});

describe('personal correction methods', () => {
  const personal = {
    enabled: true, strategy: 'hybrid-choice' as const, concurrency: 8 as const,
    scheduling: 'synchronized-waves' as const, granularity: 'subcriterion' as const,
    parameters: { thinking: true, reasoningEffort: 'low' as const, smartZoom: true, zoomBudget: 2,
      sharedContext: true, temperature: 0.6, prefixMode: 'first-useful' as const },
  };

  it('executes personal diagram options with the configured model and preserves the text promotion and snapshot', () => {
    const settings = { ...withBoth(), personalMethods: { diagram: personal } };
    const snapshot = resolveOperationalExecution(settings, {}, 'mixed', new Map([['bio',true],['sci',false]]));
    expect(snapshot.methods).toMatchObject({ standard: { revision: 'bio' }, diagram: { source: 'personal' } });
    expect(snapshot.diagram).toMatchObject({ analysisModel: diagram.model, criterionConcurrency: 8,
      callScheduling: 'synchronized-waves', thinking: true, thinkingLevel: 'low', sharedResponsesCorrection: true,
      hybridVisualChoice: true, smartZoom: true, smartZoomBudget: 2, analysisTemperature: 0.6,
      multimodalPrefixMode: 'first-useful' });
    expect(hasAdoptedDiagramStrategy(snapshot)).toBe(true);
    expect(JSON.stringify(describeExecution(snapshot))).not.toContain('secret');
    const changed = { ...settings, personalMethods: { diagram: { ...personal, enabled: false } } };
    expect(resolveOperationalExecution(changed, {}, 'diagram').revision).toBe('sci');
    expect(snapshot.diagram.criterionConcurrency).toBe(8);
  });

  it('keeps the previous draft after a deliberate switch to Standard or a promotion', () => {
    const settings = { ...withBoth(), personalMethods: { diagram: personal } };
    const standard = selectStandardMethod(settings, 'diagram');
    expect(standard.personalMethods?.diagram).toEqual({ ...personal, enabled: false });
    expect(resolveOperationalExecution(standard, {}, 'diagram').revision).toBe('standard-v1');
    const promoted = adoptExecutionProfile(settings, d, {});
    expect(promoted.personalMethods?.diagram).toEqual({ ...personal, enabled: false });
    expect(resolveOperationalExecution(promoted, {}, 'diagram').revision).toBe('sci');
  });

  it('explains an incompatible personal method and never sends an automatic fallback to a cloud address', () => {
    const broken = { ...configuration, personalMethods: { diagram: { ...personal, strategy: 'hybrid-logprobs' as const } } };
    const fallback = resolveOperationalExecution(broken, {}, 'diagram');
    expect(fallback.methods?.diagram?.fallback?.reason).toMatch(/LogProbs/);
    expect(fallback.revision).toBe('standard-v1');
    const cloud = { ...diagram, connection: { ...diagram.connection, address: 'https://public-server.example.com/v1/responses' } };
    expect(() => resolveOperationalExecution({ ...broken, diagram: cloud }, {}, 'diagram')).toThrow(/Aucun repli/);
  });
});
