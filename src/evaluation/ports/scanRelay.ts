import type { ScanBatchRelay } from './scanBatch.ts';

export type Pairing = { id: string; phoneUrl: string; qrSvg: string; expiresInSeconds: number };
export type ScanFile = { name: string; mime: string; size: number };
export type ScanConnection = { origin: string; token: string };

export interface ScanRelay {
  batch?: ScanBatchRelay;
  verify(connection: ScanConnection, signal?: AbortSignal): Promise<void>;
  pair(connection: ScanConnection, signal?: AbortSignal): Promise<Pairing>;
  status(connection: ScanConnection, id: string, signal?: AbortSignal): Promise<ScanFile | null>;
  receive(connection: ScanConnection, id: string, file: ScanFile, signal?: AbortSignal): Promise<Blob>;
  close(connection: ScanConnection, id: string, ack: boolean, signal?: AbortSignal): Promise<void>;
}

export function scanOrigin(value: string): string {
  const url = new URL(value.trim());
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Indiquez une adresse HTTPS du relais, sans chemin.');
  }
  return url.origin;
}
