import type { LocalCorrection } from '../../domain/localCorrection.ts';
import { toBackgroundJobOverview, type BackgroundCorrectionJob } from '../../domain/backgroundCorrection.ts';
import type { BackgroundCorrectionRepository } from '../../ports/backgroundCorrectionRepository.ts';
import type { ImageInput } from '../../ports/aiProvider.ts';
import type { LocalMemoryEntry, LocalMemoryQuery } from '../../domain/localMemory.ts';
import { rankLocalMemories } from '../../domain/localMemory.ts';

import type { LocalCorrectionRepository } from '../../ports/localCorrectionRepository.ts';
import { STORE_NAME, CORRECTION_STORE_NAME, BACKGROUND_CORRECTION_STORE_NAME, BACKGROUND_TRANSCRIPTION_STORE_NAME, openDatabase, requestToPromise, transactionToPromise } from '../../../shared/adapters/storage/indexedDbMemory.ts';

import { ARCHIVE_PROJECTION_STORE, QUEUE_PROJECTION_STORE, rebuildCorrectionProjection, writeCorrectionProjection } from '../../../shared/adapters/storage/correctionProjections.ts';

// A count check is cheap and repairs external/legacy raw imports that bypassed
// the repository. Normal writes update the projection in the same transaction.
async function ensureProjections(db: IDBDatabase, source: string, target: string): Promise<void> {
  const probe = db.transaction([source, target], 'readonly');
  const [originalCount, projectedCount] = await Promise.all([
    requestToPromise(probe.objectStore(source).count()), requestToPromise(probe.objectStore(target).count()),
  ]);
  if (originalCount !== projectedCount) {
    const repair = db.transaction([source, target], 'readwrite');
    const completed = transactionToPromise(repair);
    await rebuildCorrectionProjection(repair, source);
    await completed;
  }
}

async function readProjections<T>(db: IDBDatabase, source: string, target: string, assignmentId?: string): Promise<T[]> {
  await ensureProjections(db, source, target);
  const tx = db.transaction(target, 'readonly');
  const store = tx.objectStore(target);
  const rows = assignmentId ? store.index('assignmentId').getAll(IDBKeyRange.only(assignmentId)) : store.getAll();
  return await requestToPromise(rows) as T[];
}

interface StoredMemoryEntry extends LocalMemoryEntry {
  searchText: string;
}

function toStored(entry: LocalMemoryEntry): StoredMemoryEntry { return { ...entry, searchText: `${entry.text} ${entry.kind}` }; }
function fromStored(entry: StoredMemoryEntry): LocalMemoryEntry { const { searchText: _searchText, ...memory } = entry; return memory; }

export async function saveLocalMemory(entry: LocalMemoryEntry): Promise<void> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    const completion = transactionToPromise(transaction);
    transaction.objectStore(STORE_NAME).put(toStored(entry));
    await completion;
  } finally { database.close(); }
}

export async function listLocalMemory(query: LocalMemoryQuery = {}): Promise<LocalMemoryEntry[]> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, 'readonly');
    const entries = (await requestToPromise(transaction.objectStore(STORE_NAME).getAll())) as StoredMemoryEntry[];
    const scoped = entries
      .filter((entry) => !query.correctionId || entry.correctionId === query.correctionId)
      .filter((entry) => !query.rubricFingerprint || entry.rubricFingerprint === query.rubricFingerprint)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt)).map(fromStored);
    return query.limit === undefined ? scoped : scoped.slice(0, Math.max(0, query.limit));
  } finally { database.close(); }
}

export async function findRelevantLocalMemory(query: string, scope: Omit<LocalMemoryQuery, 'limit'> = {}, limit = 5): Promise<LocalMemoryEntry[]> {
  return rankLocalMemories(await listLocalMemory(scope), query, limit);
}

export async function deleteLocalMemoryForCorrection(correctionId: string): Promise<void> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    const completion = transactionToPromise(transaction);
    const request = transaction.objectStore(STORE_NAME).index('correctionId').openCursor(IDBKeyRange.only(correctionId));
    request.onerror = () => undefined;
    request.onsuccess = () => { const cursor = request.result; if (!cursor) return; cursor.delete(); cursor.continue(); };
    await completion;
  } finally { database.close(); }
}

export async function saveLocalCorrection(correction: LocalCorrection): Promise<void> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction([CORRECTION_STORE_NAME, ARCHIVE_PROJECTION_STORE], 'readwrite');
    const completion = transactionToPromise(transaction);
    transaction.objectStore(CORRECTION_STORE_NAME).put(correction);
    writeCorrectionProjection(transaction, CORRECTION_STORE_NAME, correction);
    await completion;
  } finally { database.close(); }
}

export async function listLocalCorrections(): Promise<LocalCorrection[]> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(CORRECTION_STORE_NAME, 'readonly');
    const corrections = await requestToPromise(transaction.objectStore(CORRECTION_STORE_NAME).getAll()) as LocalCorrection[];
    return corrections.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  } finally { database.close(); }
}

/** No full image record is read during a normal archive listing. */
export async function listLocalCorrectionSummaries(): Promise<LocalCorrection[]> {
  const database = await openDatabase();
  try {
    const summaries = await readProjections<LocalCorrection>(database, CORRECTION_STORE_NAME, ARCHIVE_PROJECTION_STORE);
    return summaries.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  } finally { database.close(); }
}

export async function getLocalCorrection(id: string): Promise<LocalCorrection | null> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(CORRECTION_STORE_NAME, 'readonly');
    const result = await requestToPromise(transaction.objectStore(CORRECTION_STORE_NAME).get(id)) as LocalCorrection | undefined;
    return result ?? null;
  } finally { database.close(); }
}

export async function deleteLocalCorrection(correctionId: string): Promise<void> {
  await deleteLocalMemoryForCorrection(correctionId);
  const database = await openDatabase();
  try {
    const transaction = database.transaction([CORRECTION_STORE_NAME, ARCHIVE_PROJECTION_STORE], 'readwrite');
    const completion = transactionToPromise(transaction);
    transaction.objectStore(CORRECTION_STORE_NAME).delete(correctionId);
    transaction.objectStore(ARCHIVE_PROJECTION_STORE).delete(correctionId);
    await completion;
  } finally { database.close(); }
}


export class IndexedDbLocalCorrectionRepository implements LocalCorrectionRepository {
  saveCorrection(correction: LocalCorrection): Promise<void> {
    return saveLocalCorrection(correction);
  }

  listCorrections(): Promise<LocalCorrection[]> {
    return listLocalCorrections();
  }

  listCorrectionSummaries(): Promise<LocalCorrection[]> {
    return listLocalCorrectionSummaries();
  }

  getCorrection(id: string): Promise<LocalCorrection | null> {
    return getLocalCorrection(id);
  }

  deleteCorrection(correctionId: string): Promise<void> {
    return deleteLocalCorrection(correctionId);
  }

  saveMemory(entry: LocalMemoryEntry): Promise<void> {
    return saveLocalMemory(entry);
  }

  listMemory(query: LocalMemoryQuery = {}): Promise<LocalMemoryEntry[]> {
    return listLocalMemory(query);
  }

  findRelevantMemory(
    query: string,
    scope: Omit<LocalMemoryQuery, 'limit'> = {},
    limit = 5,
  ): Promise<LocalMemoryEntry[]> {
    return findRelevantLocalMemory(query, scope, limit);
  }

  deleteMemoryForCorrection(correctionId: string): Promise<void> {
    return deleteLocalMemoryForCorrection(correctionId);
  }
}

export class IndexedDbBackgroundCorrectionRepository implements BackgroundCorrectionRepository {
  async saveJob(job: BackgroundCorrectionJob): Promise<void> {
    const database = await openDatabase();
    try {
      const transaction = database.transaction([BACKGROUND_CORRECTION_STORE_NAME, QUEUE_PROJECTION_STORE], 'readwrite');
      const completion = transactionToPromise(transaction);
      transaction.objectStore(BACKGROUND_CORRECTION_STORE_NAME).put(job);
      writeCorrectionProjection(transaction, BACKGROUND_CORRECTION_STORE_NAME, job);
      await completion;
    } finally { database.close(); }
  }

  async deleteJob(jobId: string): Promise<void> {
    const database = await openDatabase();
    try {
      const transaction = database.transaction([BACKGROUND_CORRECTION_STORE_NAME, QUEUE_PROJECTION_STORE], 'readwrite');
      const completion = transactionToPromise(transaction);
      transaction.objectStore(BACKGROUND_CORRECTION_STORE_NAME).delete(jobId);
      transaction.objectStore(QUEUE_PROJECTION_STORE).delete(jobId);
      await completion;
    } finally { database.close(); }
  }

  async listJobs(assignmentId?: string): Promise<BackgroundCorrectionJob[]> {
    const database = await openDatabase();
    try {
      const transaction = database.transaction(BACKGROUND_CORRECTION_STORE_NAME, 'readonly');
      const store = transaction.objectStore(BACKGROUND_CORRECTION_STORE_NAME);
      const jobs = await requestToPromise(assignmentId ? store.index('assignmentId').getAll(IDBKeyRange.only(assignmentId)) : store.getAll()) as BackgroundCorrectionJob[];
      return jobs.filter((job) => !assignmentId || job.assignmentId === assignmentId).sort((left, right) => left.createdAt.localeCompare(right.createdAt));
    } finally { database.close(); }
  }

  async listJobOverviews(assignmentId?: string): Promise<BackgroundCorrectionJob[]> {
    const database = await openDatabase();
    try {
      const overviews = await readProjections<BackgroundCorrectionJob>(database, BACKGROUND_CORRECTION_STORE_NAME, QUEUE_PROJECTION_STORE, assignmentId);
      return overviews.sort((left, right) => left.createdAt.localeCompare(right.createdAt));
    } finally { database.close(); }
  }

  async getJob(id: string): Promise<BackgroundCorrectionJob | null> {
    const database = await openDatabase();
    try {
      const transaction = database.transaction(BACKGROUND_CORRECTION_STORE_NAME, 'readonly');
      const result = await requestToPromise(transaction.objectStore(BACKGROUND_CORRECTION_STORE_NAME).get(id)) as BackgroundCorrectionJob | undefined;
      return result ?? null;
    } finally { database.close(); }
  }

  async reconcileJobOverview(id: string, update: (job: BackgroundCorrectionJob) => BackgroundCorrectionJob | undefined) {
    const database = await openDatabase();
    try {
      const tx = database.transaction([BACKGROUND_CORRECTION_STORE_NAME, QUEUE_PROJECTION_STORE], 'readwrite');
      const completion = transactionToPromise(tx);
      const store = tx.objectStore(BACKGROUND_CORRECTION_STORE_NAME);
      const result = new Promise<{ overview: BackgroundCorrectionJob; changed: boolean } | null>((resolve, reject) => {
        const request = store.get(id);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          try {
            const job = request.result as BackgroundCorrectionJob | undefined;
            if (!job) { resolve(null); return; }
            const updated = update(job);
            if (updated) {
              store.put(updated);
              writeCorrectionProjection(tx, BACKGROUND_CORRECTION_STORE_NAME, updated);
            }
            resolve({ overview: toBackgroundJobOverview(updated ?? job), changed: Boolean(updated) });
          } catch (cause) {
            tx.abort();
            reject(cause);
          }
        };
      });
      return (await Promise.all([result, completion]))[0];
    } finally { database.close(); }
  }

  async getNextPendingJob(assignmentId: string): Promise<BackgroundCorrectionJob | null> {
    const database = await openDatabase();
    try {
      await ensureProjections(database, BACKGROUND_CORRECTION_STORE_NAME, QUEUE_PROJECTION_STORE);
      // Choose from compact records and retrieve only the selected canonical
      // job inside the same read transaction, preserving FIFO under updates.
      const tx = database.transaction([QUEUE_PROJECTION_STORE, BACKGROUND_CORRECTION_STORE_NAME], 'readonly');
      return await new Promise<BackgroundCorrectionJob | null>((resolve, reject) => {
        const request = tx.objectStore(QUEUE_PROJECTION_STORE).index('assignmentId').getAll(IDBKeyRange.only(assignmentId));
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const rows = request.result as BackgroundCorrectionJob[];
          const next = rows.filter(job => !job.holdForTeacher && (job.status === 'pending' || job.status === 'processing'))
            .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id))[0];
          if (!next) { resolve(null); return; }
          const get = tx.objectStore(BACKGROUND_CORRECTION_STORE_NAME).get(next.id);
          get.onsuccess = () => resolve(get.result ?? null);
          get.onerror = () => reject(get.error);
        };
        tx.onabort = () => reject(tx.error);
      });
    } finally { database.close(); }
  }

  async fingerprintImages(images: ImageInput[]): Promise<string> {
    if (!globalThis.crypto?.subtle) throw new Error('Le navigateur ne permet pas de calculer une empreinte locale des images.');
    const encoder = new TextEncoder();
    const imageFingerprints: string[] = [];
    for (const image of images) {
      const digest = await globalThis.crypto.subtle.digest('SHA-256', encoder.encode(`${image.mimeType}:${image.base64}`));
      imageFingerprints.push(Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join(''));
    }
    const aggregate = await globalThis.crypto.subtle.digest('SHA-256', encoder.encode(imageFingerprints.join('|')));
    return Array.from(new Uint8Array(aggregate), (byte) => byte.toString(16).padStart(2, '0')).join('');
  }

  async getCachedTranscription(fingerprint: string): Promise<string | null> {
    const database = await openDatabase();
    try {
      const transaction = database.transaction(BACKGROUND_TRANSCRIPTION_STORE_NAME, 'readonly');
      const cached = await requestToPromise(transaction.objectStore(BACKGROUND_TRANSCRIPTION_STORE_NAME).get(fingerprint)) as { fingerprint: string; transcription: string } | undefined;
      return cached?.transcription ?? null;
    } finally { database.close(); }
  }

  async saveCachedTranscription(fingerprint: string, transcription: string): Promise<void> {
    const database = await openDatabase();
    try {
      const transaction = database.transaction(BACKGROUND_TRANSCRIPTION_STORE_NAME, 'readwrite');
      const completion = transactionToPromise(transaction);
      transaction.objectStore(BACKGROUND_TRANSCRIPTION_STORE_NAME).put({ fingerprint, transcription, updatedAt: new Date().toISOString() });
      await completion;
    } finally { database.close(); }
  }
}
