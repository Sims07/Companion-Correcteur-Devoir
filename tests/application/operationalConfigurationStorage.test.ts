// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import { migrateOperationalBackupSettings, OPERATIONAL_CONFIGURATION_KEY, operationalConfigurationStorage } from '../../src/correction/adapters/storage/operationalConfiguration.ts';
import { LEGACY_AI_CONFIGURATION_KEY } from '../../src/correction/ports/operationalConfigurationStorage.ts';
import { publishedExecutionProfileStorage } from '../../src/evaluation/adapters/storage/publishedExecutionProfileStorage.ts';
import { operationalProfileStore } from '../../src/correction/application/adoptExecutionProfile.ts';
import type { ExecutionProfile } from '../../src/ai-engine/api/profile.ts';

beforeEach(() => localStorage.clear());

it('migrates teacher settings once and isolates later edits both ways', () => {
  const repository = operationalConfigurationStorage(localStorage);
  localStorage.setItem(LEGACY_AI_CONFIGURATION_KEY, JSON.stringify({
    endpoint: 'http://localhost:1234/api/v1/chat', apiCompatible: true, analysisModel: 'initial', visionModel: 'ocr', analysisThinking: true, analysisTopP: 0.9,
  }));
  const teacher = repository.read();
  expect(teacher).toMatchObject({ primary: { model: 'initial' }, transcription: 'ocr' });
  repository.save(teacher);
  const experiment = JSON.stringify({ analysisModel: 'experiment', visionModel: 'experiment', criterionConcurrency: 8 });
  localStorage.setItem(LEGACY_AI_CONFIGURATION_KEY, experiment);
  expect(repository.read()).toEqual(teacher);
  repository.save({ ...teacher, primary: { ...teacher.primary, model: 'teacher' } });
  expect(localStorage.getItem(LEGACY_AI_CONFIGURATION_KEY)).toBe(experiment);
  expect(repository.read().primary.model).toBe('teacher');
});

it('publishes separately and adopts an immutable revision explicitly through the port', async () => {
  const repository = operationalConfigurationStorage(localStorage);
  const published = publishedExecutionProfileStorage(localStorage);
  const teacher = repository.read();
  repository.save({ ...teacher, primary: { ...teacher.primary, model: 'test' } });
  const operational = operationalProfileStore(repository.read, repository.save, () => ({}));
  const profile: ExecutionProfile = { version: 1, roles: {}, strategy: 'generative',
    scheduling: 'continuous', concurrency: 1, granularity: 'auto', required: [], fallback: 'none' };
  await published.publish('r1', profile, ['validated']);
  expect(await operational.read()).toBeUndefined();
  await operational.adopt('r1', (await published.read('r1'))!);
  await published.publish('r2', { ...profile, concurrency: 2 }, ['validated']);
  expect(await operational.read()).toEqual({ revision: 'r1', profile });
  await expect(published.publish('r1', { ...profile, concurrency: 2 }, ['validated'])).rejects.toThrow('déjà');
});

it('round trips dormant model and connection settings with credentials intact', () => {
  const repository = operationalConfigurationStorage(localStorage);
  const configuration = { ...repository.read(),
    diagram: { model: 'schéma', enabled: false, useSeparateConnection: false,
      connection: { provider: 'compatible' as const, address: 'https://diagram.local/v1', token: 'privé' } },
    decision: { model: 'tev1:4b', enabled: false },
  };
  repository.save(configuration);
  expect(repository.read()).toEqual(configuration);
});


it('restores legacy backup connection settings while giving the operational entry precedence in modern backups', () => {
  const legacy = { [LEGACY_AI_CONFIGURATION_KEY]: JSON.stringify({
    endpoint: 'https://serveur.local/v1/responses', apiCompatible: true, apiKey: 'secret',
    analysisModel: 'local:vision', visionModel: 'local:vision',
  }) };
  const migrated = migrateOperationalBackupSettings(legacy);
  expect(migrated[LEGACY_AI_CONFIGURATION_KEY]).toBe(legacy[LEGACY_AI_CONFIGURATION_KEY]);
  localStorage.setItem(OPERATIONAL_CONFIGURATION_KEY, migrated[OPERATIONAL_CONFIGURATION_KEY]);
  expect(operationalConfigurationStorage(localStorage).read().primary).toEqual({
    provider: 'lmstudio', address: 'https://serveur.local/v1/responses', model: 'local:vision', token: 'secret',
  });
  const modern = { ...legacy, [OPERATIONAL_CONFIGURATION_KEY]: migrated[OPERATIONAL_CONFIGURATION_KEY] };
  expect(migrateOperationalBackupSettings(modern)).toBe(modern);
  const malformed = { [LEGACY_AI_CONFIGURATION_KEY]: '{' };
  expect(migrateOperationalBackupSettings(malformed)).toBe(malformed);
});

it('restores per-category assignments and explicit Standard overrides without remapping a historical profile', () => {
  const repository = operationalConfigurationStorage(localStorage);
  const profile: ExecutionProfile = { version: 1, roles: {}, strategy: 'generative', scheduling: 'continuous',
    concurrency: 1, granularity: 'criterion', required: [], fallback: 'none' };
  const scoped = { revision: 'bio', profile: { ...profile, validatedWorkload: 'standard' as const } };
  const ambiguous = { revision: 'ancien', profile };
  const settings = { ...repository.read(), adopted: [scoped, ambiguous], standardOverrides: { standard: true } };
  repository.save(settings);
  const restored = repository.read();
  expect(restored).toMatchObject({ adopted: [scoped, ambiguous], standardOverrides: { standard: true }, assignments: { standard: [scoped] } });
  expect(restored.assignments?.diagram).toBeUndefined();
  repository.save(restored);
  expect(repository.read()).toEqual(restored);
});

it('retains the personal draft with no connection fields and ignores out-of-range values on restore', () => {
  const repository = operationalConfigurationStorage(localStorage);
  const old = repository.read();
  expect(old.personalMethods).toBeUndefined();
  localStorage.setItem(OPERATIONAL_CONFIGURATION_KEY, JSON.stringify({ ...old, personalMethods: {
    diagram: { enabled: false, strategy: 'hybrid-choice', concurrency: 8, scheduling: 'continuous',
      granularity: 'subcriterion', parameters: { thinking: true, reasoningEffort: 'low', temperature: 0.6,
        smartZoomCopyBudget: 6, zoomBudget: 25, endpoint: 'https://other.invalid', apiKey: 'not-an-option' } },
    standard: { enabled: true, strategy: 'arbitrary', concurrency: 999, scheduling: 'continuous',
      granularity: 'subcriterion', parameters: { outputTokens: 4096, topP: -1 } },
  } }));
  const restored = repository.read();
  expect(restored.personalMethods?.diagram).toEqual({ enabled: false, strategy: 'hybrid-choice', concurrency: 8,
    scheduling: 'continuous', granularity: 'subcriterion', parameters: { smartZoomCopyBudget: 6, thinking: true,
      reasoningEffort: 'low', temperature: 0.6 } });
  expect(restored.personalMethods?.standard).toMatchObject({ strategy: 'generative', concurrency: 1, parameters: { outputTokens: 4096 } });
  repository.save(restored);
  expect(repository.read()).toEqual(restored);
});

it('resets a retired primary without copying a token from the laboratory', () => {
  const repository = operationalConfigurationStorage(localStorage);
  const initial = repository.read();
  localStorage.setItem(LEGACY_AI_CONFIGURATION_KEY, JSON.stringify({
    apiCompatible: true, endpoint: 'https://lab.example/v1/responses', apiKey: 'lab-secret', analysisModel: 'lab',
  }));
  localStorage.setItem(OPERATIONAL_CONFIGURATION_KEY, JSON.stringify({
    primary: { provider: 'ollama', address: 'http://localhost:11434', model: 'old', token: 'old-secret' },
  }));
  expect(repository.read()).toEqual(initial);
  expect(initial.primary).toMatchObject({ provider: 'lmstudio', token: '', model: '' });
});

it('keeps the working primary when a specialist has a retired connection', () => {
  const repository = operationalConfigurationStorage(localStorage);
  const primary = { ...repository.read().primary, token: 'current', model: 'current' };
  localStorage.setItem(OPERATIONAL_CONFIGURATION_KEY, JSON.stringify({
    primary, diagram: { model: 'old', useSeparateConnection: true,
      connection: { provider: 'ollama', address: 'http://localhost:11434', token: 'old-secret' } },
  }));
  expect(repository.read().primary).toEqual(primary);
  expect(repository.read().diagram).toBeUndefined();
});
