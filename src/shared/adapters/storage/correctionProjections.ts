/** Derived, rebuildable projections: the canonical records remain unchanged for
 * portable backups and full-detail reads. Never write these views as originals. */
export const ARCHIVE_PROJECTION_STORE = 'local-correction-overviews';
export const QUEUE_PROJECTION_STORE = 'background-correction-overviews';
export const CORRECTION_PROJECTION_STORES = [ARCHIVE_PROJECTION_STORE, QUEUE_PROJECTION_STORE] as const;

export function projectionStoreFor(source: string): string | undefined {
  return source === 'local-corrections' ? ARCHIVE_PROJECTION_STORE
    : source === 'background-corrections' ? QUEUE_PROJECTION_STORE : undefined;
}

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function array(value: unknown): unknown[] { return Array.isArray(value) ? value : []; }

export function projectCorrectionRecord(source: string, value: unknown): Record<string, unknown> {
  const row = object(value);
  if (source === 'local-corrections') {
    if (!row.snapshot) return { ...row, imagesDeferred: false };
    const snapshot = object(row.snapshot);
    return { ...row, imagesDeferred: true, pageCount: array(snapshot.images).length,
      snapshot: { ...snapshot, images: [], originalImages: undefined, subjectImages: [], transcription: null, subjectTranscription: null } };
  }
  return { ...row, imagesDeferred: true,
    images: array(row.images).map(value => {
      const image = object(value);
      return { mimeType: image.mimeType, fileName: image.fileName, base64: '' };
    }), originalImages: [], subjectImages: [] };
}

export function writeCorrectionProjection(tx: IDBTransaction, source: string, value: unknown): void {
  const name = projectionStoreFor(source);
  if (name) tx.objectStore(name).put(projectCorrectionRecord(source, value));
}

/** Migration and repair use one canonical record at a time, never getAll. */
export function rebuildCorrectionProjection(tx: IDBTransaction, source: string): Promise<void> {
  const name = projectionStoreFor(source);
  if (!name) return Promise.resolve();
  const target = tx.objectStore(name);
  target.clear();
  return new Promise((resolve, reject) => {
    const request = tx.objectStore(source).openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) { resolve(); return; }
      target.put(projectCorrectionRecord(source, cursor.value));
      cursor.continue();
    };
    request.onerror = () => reject(request.error);
  });
}
