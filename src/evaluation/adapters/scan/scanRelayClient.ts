import { annotateSessionNetworkRequest, completeSessionNetworkRequest } from '../../../shared/ports/networkRequestMetadata.ts';
import type { ScanBatchRelay } from '../../ports/scanBatch.ts';
import type { Pairing, ScanFile, ScanConnection, ScanRelay } from '../../ports/scanRelay.ts';

async function request(connection: ScanConnection, path: string, method: string, signal?: AbortSignal): Promise<Response> {
  const init = annotateSessionNetworkRequest({
    method, signal, cache: 'no-store', credentials: 'omit', redirect: 'error',
    headers: path === '/health' ? {} : { Authorization: 'Bearer ' + connection.token },
  } satisfies RequestInit, 'Relais de numérisation · ' + method, '[aucun contenu transmis]');
  const response = await fetch(connection.origin + path, init);
  // Pairing contains a live phone token and QR; the inspector must never keep
  // that response, the filename or the file itself, even when enabled.
  completeSessionNetworkRequest(init, { body: '[Réponse du relais masquée]', ...(response.ok ? {} : { error: 'HTTP ' + response.status }) });
  if (!response.ok) {
    if (response.status === 401) throw new Error('Jeton du relais incorrect.');
    if (response.status === 410) throw new Error('Session expirée ou fermée. Créez un nouveau QR code.');
    throw new Error('Le relais a répondu HTTP ' + response.status + '.');
  }
  return response;
}
export async function verifyScan(connection: ScanConnection, signal?: AbortSignal) {
  const result = await (await request(connection, '/health', 'GET', signal)).json();
  if (result.service !== 'companion-scan-server' || result.api !== 1) throw new Error('Version du relais non compatible.');
}
export async function pairScan(connection: ScanConnection, signal?: AbortSignal): Promise<Pairing> {
  const result = await (await request(connection, '/v1/sessions', 'POST', signal)).json() as Pairing;
  const phone = new URL(result.phoneUrl);
  if (!/^[a-f0-9]{64}$/.test(result.id) || phone.origin !== connection.origin || phone.pathname !== '/phone'
    || phone.search || phone.username || phone.password || !phone.hash.startsWith('#' + result.id + '.')
    || !/^[a-f0-9]{64}$/.test(phone.hash.split('.')[1] ?? '')
    || !Number.isFinite(result.expiresInSeconds) || result.expiresInSeconds <= 0 || result.expiresInSeconds > 300
    || typeof result.qrSvg !== 'string' || result.qrSvg.length > 200_000) {
    throw new Error('Réponse d’appairage du relais invalide.');
  }
  return result;
}
export async function statusScan(connection: ScanConnection, id: string, signal?: AbortSignal): Promise<ScanFile | null> {
  const result = await (await request(connection, '/v1/sessions/' + id, 'GET', signal)).json();
  if (result.file === null) return null;
  const file = result.file as ScanFile;
  if (!file || typeof file.name !== 'string' || file.name.length > 768 || !Number.isInteger(file.size)
      || file.size < 1 || file.size > 20 * 1024 * 1024 || !['application/pdf','image/jpeg','image/png','image/webp'].includes(file.mime)) {
    throw new Error('Métadonnées du fichier invalides.');
  }
  return { ...file, name: decodeURIComponent(file.name).replace(/[\\/\u0000-\u001f]/g, '_') };
}
export async function receiveScan(connection: ScanConnection, id: string, file: ScanFile, signal?: AbortSignal): Promise<Blob> {
  const blob = await (await request(connection, '/v1/sessions/' + id + '/file', 'GET', signal)).blob();
  if (blob.size !== file.size || blob.type !== file.mime) throw new Error('Le fichier reçu ne correspond pas au fichier annoncé.');
  return blob;
}
export async function closeScan(connection: ScanConnection, id: string, ack: boolean, signal?: AbortSignal) {
  await request(connection, '/v1/sessions/' + id + (ack ? '/ack' : ''), 'DELETE', signal);
}

const batch: ScanBatchRelay = {
  async pair(connection, signal) {
    const health = await (await request(connection, '/health', 'GET', signal)).json();
    if (health.service !== 'companion-scan-server' || health.batchApi !== 2) throw new Error('Installez la nouvelle version du relais Companion Scan (import en série).');
    const result = await (await request(connection, '/v2/batches', 'POST', signal)).json() as Pairing;
    const phone = new URL(result.phoneUrl);
    if (!/^[a-f0-9]{64}$/.test(result.id) || phone.origin !== connection.origin || phone.pathname !== '/batch'
      || phone.search || phone.username || phone.password || !phone.hash.startsWith('#' + result.id + '.')
      || !/^[a-f0-9]{64}$/.test(phone.hash.split('.')[1] ?? '') || !Number.isInteger(result.expiresInSeconds)
      || result.expiresInSeconds <= 0 || result.expiresInSeconds > 900 || typeof result.qrSvg !== 'string' || result.qrSvg.length > 200_000) {
      throw new Error('Réponse d’appairage du relais invalide.');
    }
    return result;
  },
  async status(connection, id, signal) {
    const result = await (await request(connection, '/v2/batches/' + id, 'GET', signal)).json();
    if (!Array.isArray(result.files) || result.files.length > 100 || typeof result.finished !== 'boolean') throw new Error('Lot invalide.');
    let total = 0;
    const files = result.files.map((file: ScanFile) => {
      if (!file || typeof file.name !== 'string' || !file.name.length || file.name.length > 768 || !Number.isInteger(file.size)
        || file.size < 1 || file.size > 20 * 1024 * 1024 || file.mime !== 'application/pdf') throw new Error('Métadonnées PDF invalides.');
      total += file.size;
      return { ...file, name: decodeURIComponent(file.name).replace(/[\\/\u0000-\u001f]/g, '_') };
    });
    if (total > 128 * 1024 * 1024 || (result.finished && !files.length)) throw new Error('Lot invalide.');
    return { files, finished: result.finished };
  },
  async receive(connection, id, index, file, signal) {
    const blob = await (await request(connection, '/v2/batches/' + id + '/files/' + index, 'GET', signal)).blob();
    if (blob.size !== file.size || blob.type !== file.mime) throw new Error('PDF reçu incomplet.');
    return blob;
  },
  async close(connection, id, signal) { await request(connection, '/v2/batches/' + id, 'DELETE', signal); },
};

export const scanRelayClient: ScanRelay = { batch, verify: verifyScan, pair: pairScan, status: statusScan, receive: receiveScan, close: closeScan };
