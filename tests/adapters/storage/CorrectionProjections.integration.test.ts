import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openDatabase, requestToPromise, transactionToPromise } from '../../../src/shared/adapters/storage/indexedDbMemory.ts';
import { ARCHIVE_PROJECTION_STORE, QUEUE_PROJECTION_STORE } from '../../../src/shared/adapters/storage/correctionProjections.ts';
import { IndexedDbBackgroundCorrectionRepository, listLocalCorrectionSummaries } from '../../../src/correction/adapters/storage/correctionRepository.ts';
import { createBackgroundCorrectionService } from '../../../src/correction/application/backgroundCorrectionService.ts';
import { createBackgroundCorrection, toBackgroundJobOverview } from '../../../src/correction/domain/backgroundCorrection.ts';
import { createLocalBackup, restoreLocalBackup } from '../../../src/shared/adapters/storage/localBackup.ts';

const image = { mimeType: 'image/png', base64: 'original-private-bytes', fileName: 'page.png' };
const job = createBackgroundCorrection({ id: 'one', assignmentId: 'devoir', label: 'Copie', question: 'Question',
  rubric: { title: 'Barème', criteria: [{ id: 'q', title: 'Q', description: '', maxPoints: 1 }] },
  correctionMode: 'integrated', images: [image], originalImages: [image], subjectImages: [image],
  detectTeacherAnnotations: false, annotationInkColor: 'none', annotationInkColorApplied: true,
  visionModel: 'vision', analysisModel: 'analysis', thinking: false,
  createdAt: '2026-01-01', updatedAt: '2026-01-01' });
const archive = { id: 'archive', updatedAt: '2026-01-01', snapshot: { images: [image], originalImages: [image], subjectImages: [image], transcription: 'texte' } };

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('correction projections', () => {
  it('migrates version 7 without changing full original records and never scans their images during normal listing', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    const request = indexedDB.open('companion-correcteur-devoir', 7);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('local-corrections', { keyPath: 'id' }).put(archive);
      const store = request.result.createObjectStore('background-corrections', { keyPath: 'id' });
      store.createIndex('assignmentId', 'assignmentId');
      store.put(job);
    };
    const old = await requestToPromise(request); old.close();
    const db = await openDatabase();
    expect(db.version).toBe(8);
    expect(db.objectStoreNames.contains(ARCHIVE_PROJECTION_STORE)).toBe(true);
    expect(db.objectStoreNames.contains(QUEUE_PROJECTION_STORE)).toBe(true);
    db.close();
    const repository = new IndexedDbBackgroundCorrectionRepository();
    const getAll = vi.spyOn(IDBObjectStore.prototype, 'getAll');
    const cursor = vi.spyOn(IDBObjectStore.prototype, 'openCursor');
    const fullReads = vi.spyOn(IDBObjectStore.prototype, 'get');
    expect(await repository.listJobOverviews('devoir')).toEqual([toBackgroundJobOverview(job)]);
    expect((await listLocalCorrectionSummaries())[0].snapshot?.images).toEqual([]);
    expect(getAll.mock.contexts.map(context => (context as IDBObjectStore).name)).not.toContain('local-corrections');
    expect(cursor).not.toHaveBeenCalled();
    expect(fullReads).not.toHaveBeenCalled();
    expect(await repository.getNextPendingJob('devoir')).toEqual(job);
    expect(fullReads).toHaveBeenCalledTimes(1);
    expect(await repository.getJob(job.id)).toEqual(job);
    const canonical = await openDatabase();
    expect(await requestToPromise(canonical.transaction('local-corrections').objectStore('local-corrections').get('archive'))).toEqual(archive);
    canonical.close();
    await repository.saveJob({ ...job, status: 'ready' });
    expect((await repository.listJobOverviews('devoir'))[0].status).toBe('ready');
    expect(await repository.getNextPendingJob('devoir')).toBeNull();
    await repository.deleteJob(job.id);
    expect(await repository.listJobOverviews('devoir')).toEqual([]);
  });

  it('repeated navigation over 50 five-page copies does not read canonical payloads', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    const repository = new IndexedDbBackgroundCorrectionRepository();
    const images = Array.from({ length: 5 }, (_, i) => ({ ...image, fileName: 'page-' + i, base64: 'x'.repeat(100_000) }));
    for (let i = 0; i < 50; i++) await repository.saveJob({ ...job, id: 'job-' + i, images, originalImages: images });
    const read = vi.spyOn(IDBObjectStore.prototype, 'get');
    const all = vi.spyOn(IDBObjectStore.prototype, 'getAll');
    const scan = vi.spyOn(IDBObjectStore.prototype, 'openCursor');
    for (let visit = 0; visit < 30; visit++) {
      const rows = await repository.listJobOverviews('devoir');
      expect(rows).toHaveLength(50);
      expect(rows.every(row => row.images.every(page => page.base64 === ''))).toBe(true);
    }
    expect(read).not.toHaveBeenCalled();
    expect(scan).not.toHaveBeenCalled();
    expect(all.mock.contexts.map(context => (context as IDBObjectStore).name)).not.toContain('background-corrections');
    expect((await repository.getNextPendingJob('devoir'))?.images).toEqual(images);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('recovers only interrupted or obsolete copies during overlapping startup lists', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    const repository = new IndexedDbBackgroundCorrectionRepository();
    const images = Array.from({ length: 5 }, (_, i) =>
      ({ ...image, fileName: 'partiel.pdf · page ' + (i + 1), base64: 'x'.repeat(100_000) }));
    const studentIdentity = { firstName: 'Ada', lastName: 'Test', studentNumber: null, confidence: 'high' as const };
    const result = { criterionId: 'q', points: 0.75, rationale: 'Justification', evidence: 'Preuve fictive', confidence: 'high' as const };
    for (let i = 0; i < 50; i++) {
      await repository.saveJob({
        ...job, id: 'job-' + i, assignmentId: i < 25 ? 'devoir' : 'autre-devoir', images, originalImages: images,
        ...(i === 0 ? { status: 'processing', completedCriteria: 1, partialCriteria: [result] } : {}),
        ...(i === 26 ? { status: 'ready', studentIdentity, label: 'partiel.pdf' } : {}),
        ...(i === 27 ? { status: 'completed', studentIdentity, label: 'Saisie manuelle', labelManuallyEdited: true,
          proposal: { summary: '', criteria: [result], questionsForTeacher: [], finalScore: 0.75 } } : {}),
      });
    }
    const workspace = { createProvider: vi.fn() } as unknown as Parameters<typeof createBackgroundCorrectionService>[1];
    const services = () => createBackgroundCorrectionService(repository, workspace);
    const fullList = vi.spyOn(repository, 'listJobs');
    const read = vi.spyOn(IDBObjectStore.prototype, 'get');
    const repair = vi.spyOn(repository, 'reconcileJobOverview');
    const startup = (service: ReturnType<typeof services>) => Promise.all([
      service.listJobOverviews!('devoir'), service.listJobOverviews!(), service.listJobSummaries(),
    ]);
    const [scoped, global, summaries] = await startup(services());
    expect(scoped).toHaveLength(25);
    expect(global).toHaveLength(50);
    expect(global.every(item => item.images.every(page => !page.base64))).toBe(true);
    expect(scoped.find(item => item.id === 'job-0')).toMatchObject({
      status: 'failed', completedCriteria: 1, partialCriteria: [result], proposal: { finalScore: 0.75 },
    });
    expect(global.find(item => item.id === 'job-26')?.label).toBe('Test Ada');
    expect(summaries.find(item => item.id === 'job-27')).toMatchObject({ label: 'Saisie manuelle', score: 0.75 });
    expect(fullList).not.toHaveBeenCalled();
    expect(repair.mock.calls.map(([id]) => id).sort()).toEqual(['job-0', 'job-26']);
    const canonicalIds = () => read.mock.calls.flatMap(([id], index) =>
      (read.mock.contexts[index] as IDBObjectStore).name === 'background-corrections' ? [id] : []);
    expect(canonicalIds().sort()).toEqual(['job-0', 'job-26']);
    read.mockClear(); repair.mockClear();
    const [scopedAfter, globalAfter] = await startup(services());
    expect(scopedAfter).toEqual(scoped);
    expect(globalAfter).toEqual(global);
    expect(canonicalIds()).toEqual([]);
    expect(repair).not.toHaveBeenCalled();
    expect((await repository.getJob('job-0'))?.originalImages).toEqual(images);
    expect(workspace.createProvider).not.toHaveBeenCalled();
  });

  it('exports only canonical stores and restores their projections in the same transaction', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    const repository = new IndexedDbBackgroundCorrectionRepository();
    await repository.saveJob(job);
    const storage = { length: 0, key: () => null, getItem: () => null, setItem: () => {}, removeItem: () => {} };
    const backup = await createLocalBackup(storage);
    expect(backup.indexedDb.version).toBe(7);
    expect(Object.keys(backup.indexedDb.stores)).not.toContain(QUEUE_PROJECTION_STORE);
    const db = await openDatabase();
    const tx = db.transaction(['background-corrections', QUEUE_PROJECTION_STORE], 'readwrite');
    const done = transactionToPromise(tx);
    tx.objectStore('background-corrections').clear(); tx.objectStore(QUEUE_PROJECTION_STORE).clear();
    await done; db.close();
    await restoreLocalBackup(backup, 'merge', storage);
    expect(await repository.getJob(job.id)).toEqual(job);
    const restored = await openDatabase();
    expect(await requestToPromise(restored.transaction(QUEUE_PROJECTION_STORE).objectStore(QUEUE_PROJECTION_STORE).get(job.id))).toEqual(toBackgroundJobOverview(job));
    restored.close();
  });
});
