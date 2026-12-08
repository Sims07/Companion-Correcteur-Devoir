import 'fake-indexeddb/auto';
import { webcrypto } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { experimentalLabRepository } from '../../src/evaluation/adapters/storage/experimentalLabRepository.ts';
import { publishedExecutionProfileStorage } from '../../src/evaluation/adapters/storage/publishedExecutionProfileStorage.ts';
import { runExperimentalCorrection } from '../../src/evaluation/application/experimentalCorrection.ts';
import { defaultAiModelConfiguration } from '../../src/shared/domain/aiModelProfiles.ts';
import type { CorrectionWorkspaceService, Rubric } from '../../src/correction/api/index.ts';
import { resolveOperationalExecution, migrateOperationalConfiguration } from '../../src/correction/domain/operationalConfiguration.ts';

const rubric: Rubric = { title: 'Cellule', criteria: [
  { id: 'cell', title: 'Membrane', description: 'Décrire son rôle.', maxPoints: 2 },
] };
const configuration = { ...defaultAiModelConfiguration, analysisModel: 'test:4b', visionModel: 'test:4b', apiKey: 'secret' };
const input = {
  category: 'biology' as const, question: 'Quel est le rôle de la membrane ?', rubric, subjectImages: [],
  copies: ['a', 'b'].map(id => ({
    id, reference: [2], images: [{ base64: id, mimeType: 'image/png' }],
  })),
  configuration, repetitions: 2, classroomCorpus: true, runtime: 'Ollama', quantization: 'Q4',
};
const answer = { criterionId: 'cell', points: 2, rationale: 'Elle régule les échanges.', evidence: 'Régule les échanges.', confidence: 'high' };
const rawAnswer = JSON.stringify({ summary: 'Réponse complète', finalScore: 2, criteria: [answer], questionsForTeacher: [] });
const classifier = { classifyPages: vi.fn() };
const signal = () => new AbortController().signal;
vi.stubGlobal('crypto', webcrypto);

function gateway(generate = vi.fn(async () => rawAnswer)) {
  return { createProvider: () => ({ id: 'fake', generate }), checkReady: vi.fn(async () => {}) } satisfies Pick<CorrectionWorkspaceService, 'createProvider' | 'checkReady'>;
}

it('records real calls, versions validated evidence atomically and allows explicit adoption', async () => {
  const entries = new Map<string, string>();
  const legacy = publishedExecutionProfileStorage({
    getItem: key => entries.get(key) ?? null, setItem: (key, value) => { entries.set(key, value); },
  });
  const repo = experimentalLabRepository(legacy);
  const deployed = gateway();
  const campaign = await runExperimentalCorrection(input, deployed, classifier, signal(), vi.fn());
  expect(campaign.trials).toHaveLength(4);
  expect(deployed.checkReady).toHaveBeenCalledTimes(4);
  expect(campaign.assessment?.passes).toBe(true);
  expect(campaign.issues).toEqual([]);
  expect(JSON.stringify(campaign)).not.toContain('secret');
  await repo.saveCampaign(campaign);
  const first = await repo.createRevision(campaign.id, 'Biologie');
  await expect(repo.transition(first.id, 'published')).rejects.toThrow('Transition');
  await repo.transition(first.id, 'experimental');
  await repo.transition(first.id, 'candidate');
  await repo.transition(first.id, 'validated');

  const teacher = migrateOperationalConfiguration(configuration);
  expect(resolveOperationalExecution(teacher, {}, 'standard').revision).toBe('standard-v1');
  expect(await repo.read(first.id)).toBeUndefined();
  await repo.transition(first.id, 'published');
  const profile = await repo.read(first.id);
  expect(profile?.validatedWorkload).toBe('standard');
  const adopted = { ...teacher, adopted: [{ revision: first.id, profile: profile! }] };
  expect(resolveOperationalExecution(adopted, {}, 'standard').revision).toBe(first.id);
  expect(resolveOperationalExecution(adopted, {}, 'diagram').revision).toBe('standard-v1');
  const otherVersions = await Promise.all([
    repo.createRevision(campaign.id, 'Révision suivante', first.series),
    repo.createRevision(campaign.id, 'Révision parallèle', first.series),
  ]);
  expect(otherVersions.map(revision => revision.version).sort()).toEqual([2, 3]);
  await repo.transition(first.id, 'revoked');
  expect(await repo.read(first.id)).toBeUndefined();
  expect((await repo.revisions()).find(item => item.id === first.id)).toMatchObject({ state: 'revoked', profile });
  expect((await repo.campaigns()).find(item => item.id === campaign.id)?.trials).toHaveLength(4);

  await legacy.publish('historique', campaign.profile, ['historique']);
  expect(await repo.read('historique')).toEqual(campaign.profile);
});

it('keeps synthetic and failed runs out of validation and handles cancellation', async () => {
  const campaign = await runExperimentalCorrection({ ...input, classroomCorpus: false },
    gateway(vi.fn(async () => { throw new Error('inaccessible'); })), classifier, signal(), vi.fn());
  expect(campaign.trials.every(trial => trial.error)).toBe(true);
  expect(campaign.assessment?.passes).toBe(false);
  const repo = experimentalLabRepository({ read: async () => undefined, publish: async () => {} });
  await repo.saveCampaign(campaign);
  const revision = await repo.createRevision(campaign.id, 'Essai échoué');
  await repo.transition(revision.id, 'experimental');
  await expect(repo.transition(revision.id, 'candidate')).rejects.toThrow('conditions de validation');

  const abort = new AbortController();
  const provider = gateway(vi.fn(async () => {
    abort.abort();
    return rawAnswer;
  }));
  await expect(runExperimentalCorrection(input, provider, classifier, abort.signal, vi.fn())).rejects.toMatchObject({ name: 'AbortError' });
  expect(provider.checkReady).toHaveBeenCalledTimes(1);
});

it('does not rank a significantly less accurate result ahead of an eligible result on the same corpus', async () => {
  const [fast, correct] = await Promise.all([
    runExperimentalCorrection(input, gateway(vi.fn(async () => JSON.stringify({
      summary: 'Réponse', finalScore: 0, criteria: [{ ...answer, points: 0 }], questionsForTeacher: [],
    }))), classifier, signal(), vi.fn()),
    runExperimentalCorrection(input, gateway(), classifier, signal(), vi.fn()),
  ]);
  const { rankCampaigns } = await import('../../src/evaluation/domain/experimentalValidation.ts');
  expect(fast.corpusId).toBe(correct.corpusId);
  expect(rankCampaigns([fast, correct]).map(item => item.id)).toEqual([correct.id, fast.id]);
});

it('routes mixed copies through the shared text provider and the direct diagram use case', async () => {
  const visualCriterion = {
    id: 'diagram', title: 'Schéma', description: 'Représenter la cellule.', maxPoints: 1,
    analysisMode: 'scientific-diagram' as const,
  };
  const study = {
    ...input, category: 'mixed' as const, repetitions: 1,
    rubric: { ...rubric, criteria: [...rubric.criteria, visualCriterion] },
    copies: [{ id: 'mixed', reference: [2, 1], images: [
      { base64: 'written', mimeType: 'image/png' }, { base64: 'diagram', mimeType: 'image/png' },
    ] }],
  };
  const classifyPages = vi.fn(async () => [
    { pageNumber: 1, kind: 'text' as const, reason: 'Texte manuscrit', confidence: 1 },
    { pageNumber: 2, kind: 'scientific-diagram' as const, reason: 'Schéma', confidence: 1 },
  ]);
  const generate = vi.fn(async (request: Parameters<ReturnType<CorrectionWorkspaceService['createProvider']>['generate']>[0]) => {
    if (!request.directGenerativeVision) return rawAnswer;
    const criterion = { ...answer, criterionId: 'diagram', points: 1, rationale: 'La cellule est représentée.' };
    return JSON.stringify({ summary: 'Schéma', finalScore: 1, criteria: [criterion], questionsForTeacher: [] });
  });
  const result = await runExperimentalCorrection(study, {
    createProvider: () => ({ id: 'fake', generate }), checkReady: vi.fn(async () => {}),
  }, { classifyPages }, signal(), vi.fn());
  expect(classifyPages).toHaveBeenCalledOnce();
  expect(generate.mock.calls.map(([request]) => [request.directGenerativeVision ?? false, request.images?.[0]?.base64]))
    .toEqual([[true, 'diagram'], [false, 'written']]);
  expect(result.trials[0].scores).toEqual([2, 1]);
  expect(result.trials[0].proposal?.finalScore).toBe(3);
  expect(result.profile.validatedWorkload).toBe('mixed');
});

it('compares paired grades with only the other transcribed responses and teacher marks', async () => {
  const generate = vi.fn(async (request: Parameters<ReturnType<CorrectionWorkspaceService['createProvider']>['generate']>[0]) =>
    request.visionOnly ? 'Texte-' + request.images?.[0].base64 : rawAnswer);
  const study = { ...input, compareReferences: true, repetitions: 1,
    copies: input.copies.map((copy, i) => ({ ...copy, grade: i, reference: [] })) };
  const result = await runExperimentalCorrection(study, { ...gateway(), createProvider: () => ({ id: 'fake', generate }) }, classifier, signal(), vi.fn());
  const requests = generate.mock.calls.map(([r]) => r);
  expect(requests.slice(0, 2).every(r => r.visionOnly)).toBe(true);
  for (const [index, trial] of result.trials.entries()) {
    const prompt = requests[index + 2].question;
    if (trial.arm === 'baseline') expect(prompt).toBe(input.question);
    else {
      expect(prompt).toContain(trial.copy === 'a' ? 'Texte-b' : 'Texte-a');
      expect(prompt).not.toContain('Texte-' + trial.copy);
      expect(prompt).toContain('"total":' + (trial.copy === 'a' ? 1 : 0));
    }
  }
  expect(result.trials.map(t => t.arm)).toEqual(['baseline', 'examples', 'examples', 'baseline']);
  expect(result.assessment).toBeUndefined();
  const { pairedGradeErrors } = await import('../../src/evaluation/domain/referenceComparison.ts');
  expect(pairedGradeErrors(result.trials, result.referenceGrades!)).toMatchObject({ pairs: 2, baseline: 1.5, examples: 1.5 });
  expect(pairedGradeErrors(result.trials.map((trial, i) => ({ ...trial, error: i === 1 })), result.referenceGrades!))
    .toMatchObject({ pairs: 1, attempted: 2, baseline: 1 });
  await expect(runExperimentalCorrection({ ...study, copies: study.copies.map(copy => ({ ...copy, images: study.copies[0].images })) },
    gateway(), classifier, signal(), vi.fn())).rejects.toThrow('distinctes');
});

it('includes the other response in question-specific instructions and rejects contradictory marks', async () => {
  const generate = vi.fn(async (request: Parameters<ReturnType<CorrectionWorkspaceService['createProvider']>['generate']>[0]) =>
    request.visionOnly ? 'Texte-' + request.images?.[0].base64 : rawAnswer);
  const study = { ...input, compareReferences: true, repetitions: 1, rubric: { ...rubric, criteria: rubric.criteria.map(c => ({
    ...c, correctionContract: { question: { id: '1', instruction: 'Justifiez.' }, expectedRelation: '', acceptedAlternatives: '', contradictions: '' },
  })) } };
  const provider = { ...gateway(), createProvider: () => ({ id: 'fake', generate }) };
  await runExperimentalCorrection(study, provider, classifier, signal(), vi.fn());
  const contract = (index: number) => JSON.parse(generate.mock.calls[index][0].rubric).criteria[0].correctionContract.question.instruction;
  expect(contract(2)).toBe('Justifiez.');
  expect(contract(3)).toContain('Texte-b');
  expect(contract(3)).not.toContain('Texte-a');
  await expect(runExperimentalCorrection({ ...study, copies: input.copies.map(copy => ({ ...copy, grade: 1 })) },
    provider, classifier, signal(), vi.fn())).rejects.toThrow('correspondre');
});
