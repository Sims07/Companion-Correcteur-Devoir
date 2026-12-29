import type { NetworkInspection } from '../../shared/ports/networkInspection.ts';
import type { LocalBackup, BackupSummary, RestoreMode, RestoreSummary, LargeBackupInspection, LargeBackupProgress } from '../../shared/domain/backupContracts.ts';

import type { ConfigurationTransfer } from './configurationTransfer.ts';

export interface BackupOperations {
  createLocalBackup(): Promise<LocalBackup>;
  parseLocalBackup(text: string): LocalBackup;
  summarizeLocalBackup(backup: LocalBackup): BackupSummary;
  restoreLocalBackup(backup: LocalBackup, mode: RestoreMode): Promise<RestoreSummary>;
  restoreInspectedBackupSettings(inspection: LargeBackupInspection, mode: RestoreMode): Promise<RestoreSummary>;
  inspectLargeBackupInWorker(file: File, progress?: (update: LargeBackupProgress) => void): Promise<LargeBackupInspection>;
  restoreLargeBackupInWorker(file: File, inspection: LargeBackupInspection, mode: RestoreMode, progress?: (update: LargeBackupProgress) => void): Promise<RestoreSummary>;
  migrateOperationalBackupSettings(settings: Record<string, string>): Record<string, string>;
  describeLargeBackupFailure(cause: unknown): string;
}

export interface BrowserOperations {
  network: NetworkInspection;
  backup: BackupOperations;
  configuration: ConfigurationTransfer;
  requestPersistentStorage(): Promise<'granted' | 'denied' | 'unsupported'>;
}
