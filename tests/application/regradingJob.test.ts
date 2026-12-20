import { describe, expect, it } from 'vitest';
import { createRegradingJob, planBatchRegrading } from '../../src/correction/application/regradingJob.ts';
import type { BackgroundJobSummary } from '../../src/correction/domain/backgroundCorrection.ts';
import type { LocalCorrection } from '../../src/correction/domain/localCorrection.ts';
import type { RegradingAssignment, RegradingOptions } from '../../src/correction/application/regradingJob.ts';

const oldRubric = { title: 'Ancien barème', criteria: [{ id: 'old', title: 'Ancien critère', description: '', maxPoints: 4 }] };
const newRubric = { title: 'Nouveau barème', criteria: [{ id: 'new', title: 'Nouveau critère', description: '', maxPoints: 10 }] };
const page = { base64: 'Y29waWU=', mimeType: 'image/png', fileName: 'page.png' };
const markedPage = { base64: 'YW5ub3RhdGlvbnM=', mimeType: 'image/png', fileName: 'original.png' };
const archived: LocalCorrection = {
  id: 'validated-1', assignmentId: 'assignment-1', label: 'Copie validée',
  rubricTitle: oldRubric.title, rubricFingerprint: 'old-fingerprint',
  createdAt: '2026-11-01T09:00:00.000Z', updatedAt: '2026-11-01T10:00:00.000Z',
  snapshot: {
    assignmentTitle: 'Biologie', question: 'Ancienne consigne', rubric: oldRubric,
    proposal: { summary: '', criteria: [], questionsForTeacher: [], finalScore: 3 },
    review: [], teacherQuestions: '', images: [page], originalImages: [markedPage],
    transcription: 'ancienne transcription', subjectImages: [], subjectTranscription: null,
    correctionMode: 'integrated', maximumPoints: 4,
    detectTeacherAnnotations: true, annotationInkColor: 'red',
  },
};
const assignment: RegradingAssignment = {
  id: 'assignment-1', question: 'Consigne actuelle', rubric: newRubric,
  correctionMode: 'integrated', isScientificDiagram: false,
};
const options: RegradingOptions = {
  id: 'regrade-job-1', now: '2026-11-17T09:00:00.000Z',
  visionModel: 'vision', analysisModel: 'analysis', thinking: false,
};

describe('createRegradingJob', () => {
  it('creates a fresh pending attempt from the saved pages with the current rubric, preserving the archive', () => {
    const before = structuredClone(archived);
    const job = createRegradingJob(archived, assignment, options);
    expect(job).toMatchObject({
      id: 'regrade-job-1', assignmentId: 'assignment-1',
      regradeOfCorrectionId: 'validated-1', label: 'Copie validée',
      rubric: newRubric, question: 'Consigne actuelle',
      status: 'pending', transcription: null, proposal: null,
      partialCriteria: [], completedCriteria: 0, totalCriteria: 1,
      detectTeacherAnnotations: true, annotationInkColor: 'none', annotationInkColorApplied: true,
    });
    expect(job.images).toEqual([page]);
    expect(job.originalImages).toEqual([page]); // no teacher-ink regression
    job.images[0]!.base64 = 'changed';
    job.rubric.criteria[0]!.title = 'changed';
    expect(archived).toEqual(before);
    expect(assignment.rubric).toEqual(newRubric);
  });

  it('uses the diagram direct flow and preserves a separate reference subject', () => {
    const diagram = createRegradingJob(archived, { ...assignment, isScientificDiagram: true }, options);
    expect(diagram.gradingFlow).toBe('scientific-diagram-direct');
    const separate = createRegradingJob({
      ...archived, snapshot: { ...archived.snapshot!, subjectImages: [page], subjectTranscription: 'Sujet lu' },
    }, { ...assignment, correctionMode: 'separate' }, options);
    expect(separate.subjectImages).toEqual([page]);
    expect(separate.subjectTranscription).toBe('Sujet lu');
    expect(separate.correctionMode).toBe('separate');
  });

  it('rejects an absent/deferred archive and does not silently change assignments', () => {
    expect(() => createRegradingJob({ ...archived, imagesDeferred: true }, assignment, options)).toThrow('images');
    expect(() => createRegradingJob({ ...archived, snapshot: undefined }, assignment, options)).toThrow('images');
    expect(() => createRegradingJob({ ...archived, snapshot: { ...archived.snapshot!, images: [] } }, assignment, options)).toThrow('images');
    expect(() => createRegradingJob(archived, { ...assignment, id: 'another' }, options)).toThrow('autre devoir');
    expect(() => createRegradingJob(archived, { ...assignment, rubric: { ...newRubric, criteria: [] } }, options)).toThrow('barème');
    expect(() => createRegradingJob(archived, { ...assignment, correctionMode: 'separate' }, options)).toThrow('sujet de référence');
  });
});

it('plans one new attempt per existing copy and never replays an obsolete archive', () => {
  const latest = { ...archived, id: 'validated-2', previousCorrectionId: archived.id };
  const second = { ...archived, id: 'different-copy', label: archived.label };
  const third = { ...archived, id: 'third-copy' };
  const baseJob: BackgroundJobSummary = { id: 'job', assignmentId: assignment.id, label: 'Copie',
    status: 'failed', phase: 'complete', score: null, maximumPoints: 4, pageCount: 1,
    progress: { completedPages: 1, totalPages: 1, completedCriteria: 0, totalCriteria: 1 },
    error: null, createdAt: options.now, updatedAt: options.now };
  const result = planBatchRegrading(assignment.id, [archived, latest, second, third], [
    { ...baseJob, id: 'attempt', regradeOfCorrectionId: latest.id },
    { ...baseJob, id: 'older-attempt', regradeOfCorrectionId: latest.id, updatedAt: archived.updatedAt },
    { ...baseJob, id: 'superseded-attempt', regradeOfCorrectionId: archived.id },
    { ...baseJob, id: 'archived-job', status: 'completed' },
    { ...baseJob, id: 'another-assignment', assignmentId: 'other', status: 'processing' },
    { ...baseJob, id: 'pending', status: 'pending' },
  ]);
  expect(result.archived.map(correction => correction.id)).toEqual(['different-copy', 'third-copy']);
  expect(result.queue.map(job => job.id)).toEqual(['attempt', 'pending']);
  expect(result.count).toBe(4);
  expect(result.busy).toBe(false);
  expect(planBatchRegrading(assignment.id, [latest], [{ ...baseJob, status: 'processing' }]).busy).toBe(true);
});

import { stageBatchRegrading } from '../../src/correction/application/stageBatchRegrading.ts';
import { persistFinalCorrection, prepareFinalReview } from '../../src/correction/application/finalizeCorrection.ts';

describe('teacher batch workflow', () => {
  function stage(controller: AbortController, loadArchive: () => Promise<LocalCorrection | null>) {
    const queued: string[] = [];
    const result = stageBatchRegrading({
      plan: planBatchRegrading(assignment.id, [{ ...archived, imagesDeferred: true }], []),
      assignment, fromNotebook: true, signal: controller.signal, rubricFor: () => assignment.rubric,
      loadArchive, loadFullQueuedJob: async () => null, options: () => options,
      retry: async () => { throw new Error('unexpected retry'); },
      enqueue: async job => { queued.push(job.id); },
    });
    return { queued, result };
  }

  it('never enqueues a page retrieved after cancellation', async () => {
    const controller = new AbortController();
    const { queued, result } = stage(controller, async () => { controller.abort(); return archived; });
    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    expect(queued).toEqual([]);
  });

  it('hydrates only available archives belonging to the assignment', async () => {
    for (const archive of [null, { ...archived, assignmentId: 'other' }, archived]) {
      const { result, queued } = stage(new AbortController(), async () => archive);
      const staged = archive === archived ? [options.id] : [];
      expect(await result).toEqual({ staged, unavailable: 1 - staged.length });
      expect(queued).toEqual(staged);
    }
  });

  it('requires valid teacher scores even after bulk confirmation', () => {
    const criterionId = oldRubric.criteria[0].id;
    const input = {
      rubric: oldRubric, flagged: new Set([criterionId]), teacher: true, confirmed: false,
      review: oldRubric.criteria.map(({ id }) => ({ criterionId: id, points: 0, teacherPoints: 0,
        rationale: '', evidence: '', confidence: 'high' as const, teacherComment: '', decision: 'accepted' as const })),
    };
    expect(prepareFinalReview(input).status).toBe('confirm');
    expect(prepareFinalReview({ ...input, confirmed: true, bulkReview: [] }).status).toBe('invalid');
    const ready = prepareFinalReview({ ...input, confirmed: true });
    expect(ready.status === 'ready' && ready.review[0].acceptedWithoutReview).toBe(true);
    expect(input.review[0]).not.toHaveProperty('acceptedWithoutReview');
  });

  it('closes the job only after annotations and a successful archive write', async () => {
    for (const failure of ['annotations', 'save', 'none']) {
      const calls: string[] = [];
      const record = (step: string) => {
        calls.push(step);
        if (step === failure) throw new Error(step);
      };
      const result = persistFinalCorrection(archived, {
        annotations: Promise.resolve().then(() => record('annotations')),
        save: async () => record('save'), complete: () => record('complete'),
      });
      if (failure !== 'none') await expect(result).rejects.toThrow(failure);
      else await result;
      expect(calls).toEqual(['annotations', 'save', 'complete'].slice(0, failure === 'annotations' ? 1 : failure === 'save' ? 2 : 3));
    }
  });
});
