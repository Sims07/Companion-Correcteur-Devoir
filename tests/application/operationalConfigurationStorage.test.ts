// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import { operationalConfigurationStorage } from '../../src/correction/adapters/storage/operationalConfiguration.ts';
import { LEGACY_AI_CONFIGURATION_KEY } from '../../src/correction/ports/operationalConfigurationStorage.ts';
import { publishedExecutionProfileStorage } from '../../src/evaluation/adapters/storage/publishedExecutionProfileStorage.ts';
import { operationalProfileStore } from '../../src/correction/application/adoptExecutionProfile.ts';
import type { ExecutionProfile } from '../../src/ai-engine/api/profile.ts';

beforeEach(() => localStorage.clear());

it('migrates teacher settings once and isolates later edits both ways', () => {
  const repository = operationalConfigurationStorage(localStorage);
  localStorage.setItem(LEGACY_AI_CONFIGURATION_KEY, JSON.stringify({
    analysisModel: 'initial', visionModel: 'ocr', analysisThinking: true, analysisTopP: 0.9,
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
