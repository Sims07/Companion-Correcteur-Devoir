// This format is deliberately independent of the page URL. Browsers isolate
// localhost and GitHub Pages, so a local file is the transfer boundary.
export const LOCAL_BACKUP_FORMAT = 'companion-correcteur-local-backup';
export const LOCAL_BACKUP_VERSION = 1;
export const DATABASE_NAME = 'companion-correcteur-devoir';
export const STORES = [
  'local-memory', 'local-corrections', 'model-evaluations', 'diagnostic-history',
  'diagram-lab-archive', 'background-corrections', 'background-transcriptions',
  'scientific-diagram-drafts',
] as const;
export type StoreName = typeof STORES[number];
export type RestoreMode = 'merge' | 'update';

export interface LocalBackup {
  format: typeof LOCAL_BACKUP_FORMAT;
  version: typeof LOCAL_BACKUP_VERSION;
  createdAt: string;
  localStorage: Record<string, string>;
  indexedDb: { name: typeof DATABASE_NAME; version: number; stores: Record<StoreName, Record<string, unknown>[]> };
}
export interface BackupSummary {
  createdAt: string;
  settingCount: number;
  recordCount: number;
  storeCounts: Record<string, number>;
  biologyObservationCount: number;
}
export interface RestoreSummary {
  settingsImported: number;
  settingsPreserved: number;
  recordsImported: number;
  recordsPreserved: number;
  recordsUpdated: number;
}


export const LARGE_BACKUP_THRESHOLD = 16 * 1024 * 1024;
export type LargeBackupInspection = {
  summary: BackupSummary;
  databaseVersion: number;
  settings?: Record<string, string>;
};
export type LargeBackupProgress = { percent: number; recordsHandled: number };
