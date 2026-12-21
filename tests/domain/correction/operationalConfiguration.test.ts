import { describe, expect, it } from 'vitest';
import { resolveOperationalExecution, migrateOperationalConfiguration, describeExecution } from '../../../src/correction/domain/operationalConfiguration.ts';
import { adoptExecutionProfile } from '../../../src/correction/application/adoptExecutionProfile.ts';
import { personalMethodDefaults } from '../../../src/correction/domain/personalCorrectionMethod.ts';
import { defaultAiModelConfiguration } from '../../../src/shared/domain/aiModelProfiles.ts';
import type { ExecutionProfile } from '../../../src/ai-engine/api/profile.ts';

const primary = { provider: 'lmstudio' as const, model: 'lecture-et-analyse', address: 'http://localhost:1234/api/v1/chat', token: '' };
const profile: ExecutionProfile = { version: 1, strategy: 'generative', scheduling: 'continuous',
  concurrency: 2, granularity: 'subcriterion', roles: {}, required: [], fallback: 'none' };

describe('operational execution profiles', () => {
  it('uses one model for reading, grading and diagrams even with an optional decision model present', () => {
    const run = resolveOperationalExecution({ primary, decision: { model: 'tev1:4b' }, adopted: [] });
    expect(run.standard).toMatchObject({ visionModel: primary.model, analysisModel: primary.model, correctionMethod: 'generative' });
    expect(run.diagram).toEqual(run.standard);
    expect(run.profile.roles.decision).toBeUndefined();
  });

  it('resolves a dedicated diagram model on the same connection or its own configured server', () => {
    const sameServer = resolveOperationalExecution({ primary, diagram: { model: 'diagrammes' }, adopted: [] });
    expect(sameServer.diagram).toMatchObject({ endpoint: primary.address, analysisModel: 'diagrammes' });
    const connection = { provider: 'compatible' as const, address: 'https://diagrammes.local/v1', token: 'secret' };
    const separate = resolveOperationalExecution({ primary, diagram: { connection, model: 'diagrammes' }, adopted: [] }, {}, 'mixed');
    expect(separate.standard).toMatchObject({ endpoint: primary.address, analysisModel: primary.model, apiKey: '' });
    expect(separate.diagram).toMatchObject({ endpoint: 'https://diagrammes.local/v1/chat/completions', analysisModel: 'diagrammes', apiKey: connection.token });
    expect(JSON.stringify(describeExecution(separate))).not.toContain('secret');
  });

  it('keeps the existing local routes and separate OCR model while activating the stable profile', () => {
    const legacy = { ...defaultAiModelConfiguration, endpoint: 'https://machine.local/v1/responses', apiCompatible: true,
      analysisModel: 'analyse', visionModel: 'ocr', apiKey: 'secret', hybridVisualChoice: true, sharedResponsesCorrection: true };
    const configuration = migrateOperationalConfiguration(legacy);
    const run = resolveOperationalExecution(configuration);
    expect(run.standard).toMatchObject({ endpoint: legacy.endpoint, apiKey: 'secret', visionModel: 'ocr', analysisModel: 'analyse' });
    expect(run.diagram.hybridVisualChoice).toBe(false);
    expect(run.diagram.sharedResponsesCorrection).toBeUndefined();
  });

  it('rejects a catalogue-confirmed model without vision for image correction', () => {
    const configuration = { primary, adopted: [] };
    expect(() => resolveOperationalExecution(configuration, { primary: [{ name: primary.model, vision: false }] }))
      .toThrow('vision');
  });

  it('adopts by exact revision, rejects incompatible bindings and restores the previous validated settings', () => {
    const configuration = { primary, adopted: [] };
    const first = adoptExecutionProfile(configuration, { revision: 'r1', profile }, {});
    expect(resolveOperationalExecution(configuration).revision).toBe('standard-v1');
    const before = resolveOperationalExecution(first);
    expect(before.standard.criterionConcurrency).toBe(2);
    const candidate = { revision: 'r2', profile: { ...profile, concurrency: 4 as const } };
    const second = adoptExecutionProfile(first, candidate, {});
    expect(resolveOperationalExecution(second).standard.criterionConcurrency).toBe(4);
    expect(before.standard.criterionConcurrency).toBe(2);
    expect(resolveOperationalExecution({ ...second, adopted: second.adopted.slice(0, -1) })).toEqual(before);
    expect(() => adoptExecutionProfile(second, { ...candidate, profile }, {})).toThrow('contenu différent');
    expect(() => adoptExecutionProfile(second, { revision: 'r3', profile: { ...profile,
      roles: { generation: { connectionId: 'published', model: 'autre' } } } }, {})).toThrow('autre');
  });

  it('can use the same local multimodal generative model for validated visual decisions and fallback', () => {
    const configuration = { primary: { ...primary, provider: 'lmstudio' as const, address: 'http://localhost:1234' }, adopted: [] };
    const adopted = adoptExecutionProfile(configuration, { revision: 'hybrid-1', profile: {
      ...profile, strategy: 'hybrid-choice', fallback: 'generate-on-abstention',
      roles: { decision: { connectionId: 'laboratory', model: primary.model } },
    } }, {});
    const run = resolveOperationalExecution(adopted, {}, 'diagram');
    expect(run.diagram.hybridVisualChoice).toBe(true);
    expect(run.diagram.analysisModel).toBe(primary.model);
    expect(run.standard.hybridVisualChoice).toBe(false);
    const textual = resolveOperationalExecution(adopted, {}, 'standard');
    expect(textual.revision).toBe('hybrid-1');
    expect(textual.standard).toMatchObject({ correctionMethod: 'generative', hybridVisualChoice: false });
  });
});

it('ignores inactive models and retained connections without changing snapshots already taken', () => {
  const connection = { provider: 'lmstudio' as const, address: 'http://localhost:1234', token: 'diagram-secret' };
  const diagram = { model: 'diagrammes', connection };
  const configuration = { primary, diagram, adopted: [] };
  const previous = resolveOperationalExecution(configuration);
  const shared = resolveOperationalExecution({ ...configuration, diagram: { ...diagram, useSeparateConnection: false } });
  const primaryOnly = resolveOperationalExecution({ ...configuration, diagram: { ...diagram, enabled: false } });
  expect(previous.diagram).toMatchObject({ analysisModel: diagram.model, apiKey: connection.token });
  expect(shared.diagram).toMatchObject({ analysisModel: diagram.model, endpoint: primary.address });
  expect(primaryOnly.diagram).toMatchObject({ analysisModel: primary.model, endpoint: primary.address });
});

it('uses an explicitly enabled local decision model for text and preserves the primary image reader', () => {
  const connection = { provider: 'lmstudio' as const, address: 'http://localhost:1235/api/v1/chat', token: 'decision-secret' };
  const decision = { model: 'tev1:4b', enabled: true, connection };
  const configuration = { primary, decision, adopted: [] };
  const run = resolveOperationalExecution(configuration, {}, 'standard');
  expect(run.standard).toMatchObject({ correctionMethod: 'decision', visionModel: primary.model,
    endpoint: primary.address, analysisModel: decision.model, decisionConnection: { endpoint: connection.address } });
  expect(JSON.stringify(describeExecution(run))).not.toContain(connection.token);
  expect(resolveOperationalExecution(configuration, {}, 'diagram').diagram.correctionMethod).toBe('generative');
  expect(resolveOperationalExecution({ ...configuration, decision: { ...decision, enabled: false } }).standard)
    .toMatchObject({ correctionMethod: 'generative', analysisModel: primary.model });
  expect(resolveOperationalExecution({ ...configuration, decision: { ...decision, useSeparateConnection: false } }).standard.decisionConnection?.endpoint)
    .toBe(primary.address);
});

it('applies biology workers only to the enabled generative personal method and requires a local Responses parent', () => {
  const biology = { ...personalMethodDefaults, enabled: true, concurrency: 8 as const, parameters: { sharedContext: true } };
  const connection = { ...primary, provider: 'lmstudio' as const, address: 'https://macmini.local/v1/responses' };
  const configuration = { primary: connection, adopted: [], personalMethods: { standard: biology } };
  const run = resolveOperationalExecution(configuration, {}, 'standard');
  expect(run.standard.textCriteriaExecution).toEqual({ concurrency: 8, sharedContext: true });
  expect(run.diagram.textCriteriaExecution).toBeUndefined();
  expect(resolveOperationalExecution(configuration, {}, 'mixed').standard.textCriteriaExecution).toEqual(run.standard.textCriteriaExecution);
  expect(resolveOperationalExecution({ ...configuration, primary }, {}, 'standard').methods?.standard?.fallback).toBeDefined();
  expect(resolveOperationalExecution({ ...configuration, personalMethods: { standard: { ...biology, enabled: false } } }, {}, 'standard').standard.textCriteriaExecution).toBeUndefined();
  expect(resolveOperationalExecution({ ...configuration, primary, personalMethods: {
    standard: { ...biology, parameters: { sharedContext: false } },
  } }, {}, 'standard').standard.textCriteriaExecution).toEqual({ concurrency: 8, sharedContext: false });
});
