import type { Notebook } from '../domain/voiceNotebook.ts';

export interface VoiceNotebookConnection { endpoint: string; model: string; token: string }

export interface VoiceNotebookPort {
  load(assignmentId: string): Notebook | null;
  save(next: Notebook, expectedRevision: number | null): void;
  remove(assignmentId: string): void;
  transcribe(audio: Blob, endpoint: string, token: string, signal: AbortSignal): Promise<string>;
  interpret(notebook: Notebook, text: string, connection: VoiceNotebookConnection, signal: AbortSignal): Promise<unknown>;
}
