import type { WorkbookTable, WorkbookWrite } from '../domain/voiceNotebookWorkbook.ts';
import type { VoiceNotebookConnection } from './voiceNotebook.ts';

export interface VoiceWorkbook {
  sheets: readonly (WorkbookTable & { name: string })[];
  check(sheet: number, writes: readonly WorkbookWrite[]): { safe: WorkbookWrite[]; skipped: number; unchanged: number; updated: number };
  fill(sheet: number, writes: readonly WorkbookWrite[]): Uint8Array;
}

export type WorkbookSuggestionInput = {
  candidates: { candidate: number; headerRow: number; mode: 'model-vierge' | 'en-tetes-seuls' | 'eleves-presents';
    columns: { column: number; label: string }[]; matches: number }[];
  targets: { target: number; label: string }[];
};

export interface VoiceNotebookWorkbookPort {
  create?(notebook: import('../domain/voiceNotebook.ts').Notebook): Uint8Array;
  open(bytes: Uint8Array, signal: AbortSignal): Promise<VoiceWorkbook>;
  suggest(connection: VoiceNotebookConnection, input: WorkbookSuggestionInput, signal: AbortSignal): Promise<unknown>;
}
