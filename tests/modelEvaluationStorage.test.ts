import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { deleteModelEvaluation, getModelEvaluation, listDiagnosticHistory, listModelEvaluationSummaries, listModelEvaluations, saveDiagnosticHistory, saveModelEvaluation } from '../src/evaluation/adapters/storage/evaluationRepository.ts';
import { readEvaluationGradingResult } from '../src/shell/application/evaluationGradingResult.ts';
import { canCompareModelEvaluationRecords, getModelEvaluationStage, type ModelEvaluationRecord } from '../src/evaluation/domain/modelEvaluation.ts';

const record: ModelEvaluationRecord = {
  id: 'evaluation-1',
  completedAt: '2026-10-29T10:00:00.000Z',
  assignmentId: 'biology-midterm',
  assignmentTitle: 'Partiel de biologie',
  question: 'Expliquez la mitose.',
  rubricSnapshot: { title: 'Biologie', criteria: [{ id: 'knowledge', title: 'Connaissances', description: '', maxPoints: 4 }] },
  correctionMode: 'integrated',
  images: [{ base64: 'original-student-copy-image', mimeType: 'image/jpeg', fileName: 'page-1.jpg' }],
  subjectImages: [],
  subjectTranscription: null,
  configurations: [
    { id: 'profile-1', name: 'Gemma / Qwen', endpoint: 'http://localhost:11434', visionModel: 'gemma3:4b', analysisModel: 'qwen3.5:4b', thinking: false },
  ],
  results: [{
    profileId: 'profile-1', profileName: 'Gemma / Qwen', elapsedMs: 42000, readingMs: 12000, analysisMs: 30000,
    tokens: 1234, status: 'success', transcription: 'La mitose comporte quatre phases.', raw: '{"criteria":[]}',
    score: 3, proposal: { summary: 'Partiel', questionsForTeacher: [], criteria: [{ criterionId: 'knowledge', points: 3, rationale: 'Deux phases sont bien expliquées.', evidence: 'prophase et métaphase', confidence: 'medium' }], finalScore: 3 },
  }],
};

describe('local model evaluation archive', () => {
  beforeEach(async () => {
    await deleteModelEvaluation(record.id);
  });

  it('persists original images, rubric/configuration snapshots, and per-model outputs locally', async () => {
    await saveModelEvaluation(record);
    const saved = await listModelEvaluations();
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      id: record.id,
      assignmentTitle: 'Partiel de biologie',
      images: [{ base64: 'original-student-copy-image', fileName: 'page-1.jpg' }],
      configurations: [{ visionModel: 'gemma3:4b', analysisModel: 'qwen3.5:4b' }],
      results: [{ score: 3, readingMs: 12000, analysisMs: 30000, tokens: 1234, proposal: { criteria: [{ evidence: 'prophase et métaphase' }] } }],
    });
  });

  it('replays a legacy integrated experiment against its archived rubric with the same score and evidence', async () => {
    const old = { ...record, results: [{ ...record.results[0], raw: JSON.stringify(record.results[0].proposal) }] };
    await saveModelEvaluation(old);
    const saved = await getModelEvaluation(old.id);
    if (!saved) throw new Error('Archive manquante');
    expect(saved.stage).toBeUndefined();
    const previous = saved.results[0];
    const stage = getModelEvaluationStage(saved);
    const observed = readEvaluationGradingResult(stage, previous.raw, saved.rubricSnapshot);
    expect(observed).toMatchObject({ score: 3, proposal: { criteria: [{ evidence: 'prophase et métaphase' }] } });
    const replay = { ...saved, id: 'replay', stage, results: [{ ...previous, ...observed }] };
    expect(canCompareModelEvaluationRecords([saved, replay])).toBe(true);
    expect(await getModelEvaluation(old.id)).toEqual(old);
  });

  it('skips incomplete history rows without deleting the original or hiding later scores', async () => {
    const incomplete = { id: 'a-partial', completedAt: record.completedAt, results: [{ score: 9 }] };
    try {
      await saveModelEvaluation(incomplete as ModelEvaluationRecord);
      await saveModelEvaluation(record);
      expect((await listModelEvaluationSummaries()).map(item => item.id)).toEqual([record.id]);
      expect(await getModelEvaluation(incomplete.id)).toEqual(incomplete);
    } finally {
      await deleteModelEvaluation(incomplete.id);
    }
  });

  it('loads scores and image signatures for history without copying photos into RAM', async () => {
    const full: ModelEvaluationRecord = {
      ...record,
      images: [{ mimeType: 'image/jpeg', base64: 'STUDENT_PHOTO_PRIVATE_'.repeat(5000) }],
      subjectImages: [{ mimeType: 'image/png', base64: 'SUBJECT_PHOTO_PRIVATE_'.repeat(5000) }],
    };
    await saveModelEvaluation(full);

    const summaries = await listModelEvaluationSummaries();
    expect(summaries).toHaveLength(1);
    expect(summaries[0]).toMatchObject({
      id: full.id, imagesDeferred: true, originalImageCount: 1,
      images: [], subjectImages: [], results: [{ score: 3 }],
    });
    expect(summaries[0].imageSignatures).toHaveLength(1);
    expect(summaries[0].subjectImageSignatures).toHaveLength(1);
    expect(JSON.stringify(summaries)).not.toMatch(/PHOTO_PRIVATE/);

    expect(await getModelEvaluation(full.id)).toEqual(full);
    expect(await getModelEvaluation('nonexistent-evaluation')).toBeNull();
  });

  it('persists a reduced archive without photos when storage space is constrained', async () => {
    const compact: ModelEvaluationRecord = { ...record, images: [], subjectImages: [], originalImagesArchived: false };
    await saveModelEvaluation(compact);
    const archived = (await listModelEvaluations()).find((entry) => entry.id === compact.id);
    expect(archived).toEqual(compact);
    expect(archived?.results[0]?.score).toBe(3);
  });

  it('updates a saved experiment and sorts history newest first', async () => {
    await saveModelEvaluation(record);
    await saveModelEvaluation({ ...record, completedAt: '2026-10-29T11:00:00.000Z', assignmentTitle: 'Updated title' });
    await saveModelEvaluation({ ...record, id: 'evaluation-2', completedAt: '2026-10-29T12:00:00.000Z' });
    const saved = await listModelEvaluations();
    expect(saved.map((item) => item.id)).toEqual(['evaluation-2', 'evaluation-1']);
    expect(saved[1].assignmentTitle).toBe('Updated title');
  });

  it('stores full diagnostic traces with prompts and raw responses in IndexedDB', async () => {
    const trace = {
      id: 'diagnostic-1',
      completedAt: '2026-10-31T10:00:00.000Z',
      requestPrompt: 'Analyse cette copie selon le barème',
      requestPayload: JSON.stringify({ rubric: { title: 'Biologie' } }),
      raw: '{"score":12}',
    };
    await saveDiagnosticHistory([trace]);
    await expect(listDiagnosticHistory<typeof trace>()).resolves.toEqual([trace]);
    await saveDiagnosticHistory([]);
    await expect(listDiagnosticHistory<typeof trace>()).resolves.toEqual([]);
  });

  it('deletes one local evaluation without deleting the remaining history', async () => {
    await saveModelEvaluation(record);
    await saveModelEvaluation({ ...record, id: 'evaluation-2' });
    await deleteModelEvaluation(record.id);
    expect((await listModelEvaluations()).map((item) => item.id)).toEqual(['evaluation-2']);
  });
});
