import type { Pairing, ScanConnection, ScanFile } from './scanRelay.ts';

export type BatchStatus = { files: ScanFile[]; finished: boolean };
export interface ScanBatchRelay {
  pair(connection: ScanConnection, signal?: AbortSignal): Promise<Pairing>;
  status(connection: ScanConnection, id: string, signal?: AbortSignal): Promise<BatchStatus>;
  receive(connection: ScanConnection, id: string, index: number, file: ScanFile, signal?: AbortSignal): Promise<Blob>;
  close(connection: ScanConnection, id: string, signal?: AbortSignal): Promise<void>;
}
