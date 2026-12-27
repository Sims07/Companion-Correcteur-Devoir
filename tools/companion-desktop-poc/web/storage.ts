import type { ReceivedPDF } from './bridge';
const database = 'compagnon-continuity-poc-v1';
const store = 'samples';

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(database, 1);
    let expired = false;
    const timeout = setTimeout(() => {
      expired = true;
      reject(new Error('IndexedDB ne répond pas.'));
    }, 4000);
    request.onupgradeneeded = () => request.result.createObjectStore(store);
    request.onsuccess = () => {
      clearTimeout(timeout);
      if (expired) request.result.close();
      else resolve(request.result);
    };
    request.onerror = () => { clearTimeout(timeout); reject(request.error ?? new Error('IndexedDB indisponible.')); };
    request.onblocked = () => { clearTimeout(timeout); expired = true; reject(new Error('IndexedDB bloqué.')); };
  });
}
async function transaction<T>(mode: IDBTransactionMode, operation: (objects: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDB();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const request = operation(tx.objectStore(store));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error ?? request.error);
      tx.onabort = () => reject(tx.error ?? new Error('Stockage annulé.'));
    });
  } finally { db.close(); }
}
export function saveSample(pdf: ReceivedPDF) {
  return transaction('readwrite', objects => objects.put(pdf, 'last'));
}
export async function loadSample(): Promise<ReceivedPDF | undefined> {
  return transaction('readonly', objects => objects.get('last'));
}
export function deleteSample() {
  return transaction('readwrite', objects => objects.delete('last'));
}
