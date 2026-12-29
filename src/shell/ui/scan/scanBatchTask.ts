import type { ScanBatchRelay } from '../../../evaluation/ports/scanBatch.ts';
import { scanOrigin, type Pairing, type ScanConnection } from '../../../evaluation/ports/scanRelay.ts';
import { SCAN_RELAY_ORIGIN_KEY } from '../../ports/configurationTransfer.ts';

type Phase = 'idle' | 'pairing' | 'waiting' | 'receiving' | 'ready' | 'importing' | 'success' | 'failed';
type State = { phase: Phase; assignmentId?: string; title?: string; message: string; pairing?: Pairing; count?: number };
let state: State = { phase: 'idle', message: '' };
const listeners = new Set<() => void>();
type Task = { assignmentId: string; relay: ScanBatchRelay; connection: ScanConnection; controller: AbortController; pairing?: Pairing; files: File[]; expires?: ReturnType<typeof setTimeout> };
let active: Task | undefined;
let lastConnection: ScanConnection = { origin: '', token: '' };
export function getScanConnection(): ScanConnection {
  if (lastConnection.origin) return lastConnection;
  try { return { origin: scanOrigin(window.localStorage.getItem(SCAN_RELAY_ORIGIN_KEY) ?? ''), token: '' }; }
  catch { return lastConnection; }
}
export const getScanBatchState = () => state;
export function subscribeScanBatch(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
function set(next: State) { state = next; listeners.forEach(listener => listener()); }
export const isScanBusy = (value: State) => ['pairing','waiting','receiving','ready','importing'].includes(value.phase);

async function close(task: Task) {
  if (task.pairing) await task.relay.close(task.connection, task.pairing.id, AbortSignal.timeout(5000));
}
export function stopScanBatch() {
  if (state.phase === 'importing') return;
  const task = active; active = undefined;
  task?.controller.abort();
  if (task?.expires) clearTimeout(task.expires);
  if (task) void close(task).catch(() => undefined);
  set({ phase: 'idle', message: 'Transfert arrêté. Conservez les PDF sur votre téléphone.' });
}
export async function beginScanBatch(relay: ScanBatchRelay, connection: ScanConnection, assignmentId: string, title: string) {
  if (active) return;
  lastConnection = connection;
  const task: Task = { assignmentId, relay, connection, controller: new AbortController(), files: [] };
  active = task;
  const { signal } = task.controller;
  const alive = () => active === task && !signal.aborted;
  const callSignal = () => AbortSignal.any([signal, AbortSignal.timeout(20000)]);
  try {
    set({ phase: 'pairing', assignmentId, title, message: 'Connexion au relais…' });
    const pairing = await relay.pair(connection, callSignal());
    task.pairing = pairing;
    if (!alive()) { void close(task).catch(() => undefined); return; }
    // Only the verified relay address is portable; the live token stays in memory.
    try { window.localStorage.setItem(SCAN_RELAY_ORIGIN_KEY, scanOrigin(connection.origin)); } catch { /* Session address still works. */ }
    const deadline = Date.now() + pairing.expiresInSeconds * 1000;
    while (alive() && Date.now() < deadline) {
      const status = await relay.status(connection, pairing.id, callSignal());
      if (!alive()) return;
      if (status.finished) {
        for (const [index, file] of status.files.entries()) {
          set({ phase: 'receiving', assignmentId, title, message: `Réception ${index+1}/${status.files.length}…` });
          const blob = await relay.receive(connection, pairing.id, index, file, callSignal());
          if (!alive()) return;
          task.files.push(new File([blob], file.name, { type: blob.type }));
        }
        task.expires = setTimeout(() => { if (active === task && state.phase === 'ready') stopScanBatch(); }, Math.max(0, deadline - Date.now()));
        set({ phase: 'ready', assignmentId, title, count: task.files.length, message: 'PDF reçus. Préparation des copies…' });
        return;
      }
      set({ phase: 'waiting', assignmentId, title, pairing, message: status.files.length ? `${status.files.length} PDF reçu(s). Envoi en cours…` : 'Scannez le QR code puis sélectionnez vos PDF dans Fichiers.' });
      await new Promise(resolve => setTimeout(resolve, 750));
    }
    if (alive()) throw new Error('Session expirée. Conservez les PDF et créez un nouveau QR code.');
  } catch (error) {
    if (alive()) {
      active = undefined;
      void close(task).catch(() => undefined);
      set({ phase: 'failed', assignmentId, title, message: error instanceof Error ? error.message : 'Transfert impossible.' });
    }
  }
}

/** Import only into the still-selected assignment. A retry is explicit; never import twice. */
export async function importScanBatch(assignmentId: string, onImport: (files: File[]) => Promise<boolean>) {
  const task = active;
  if (!task || task.assignmentId !== assignmentId || state.phase !== 'ready') return;
  const { title } = state;
  const count = task.files.length;
  if (task.expires) clearTimeout(task.expires);
  set({ phase: 'importing', assignmentId, title, count, message: `Préparation de ${count} copie(s)…` });
  try {
    if (!await onImport(task.files)) throw new Error('Import impossible. Vérifiez le message de Companion et conservez les PDF sur le téléphone.');
    task.files = [];
    let cleanup = '';
    try { await close(task); } catch { cleanup = ' Le relais expirera automatiquement.'; }
    active = undefined;
    set({ phase: 'success', assignmentId, title, count, message: `${count} copie(s) importée(s). Vous pouvez supprimer les PDF locaux après vérification.${cleanup}` });
  } catch (error) {
    // Keep local originals intact; avoid implicit re-import after an uncertain storage result.
    active = undefined;
    task.files = [];
    void close(task).catch(() => undefined);
    set({ phase: 'failed', assignmentId, title, message: error instanceof Error ? error.message : 'Import impossible. Vérifiez le carnet avant de réessayer.' });
  }
}
