import type { WorkbookTable, WorkbookWrite } from '../domain/voiceNotebookWorkbook.ts';
import type { VoiceNotebookConnection } from './voiceNotebook.ts';

export interface VoiceWorkbook {
  sheets: readonly (WorkbookTable & { name: string })[];
  check(sheet: number, writes: readonly WorkbookWrite[]): { safe: WorkbookWrite[]; skipped: number };
  fill(sheet: number, writes: readonly WorkbookWrite[]): Uint8Array;
}

export type WorkbookSuggestionInput = {
  columns: { column: number; label: string }[];
  targets: { target: number; label: string }[];
};

export interface VoiceNotebookWorkbookPort {
  open(bytes: Uint8Array, signal: AbortSignal): Promise<VoiceWorkbook>;
  suggest(connection: VoiceNotebookConnection, input: WorkbookSuggestionInput, signal: AbortSignal): Promise<unknown>;
}
